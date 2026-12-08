import argparse
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import quote

NAME = re.compile(r'^(\d+)-[a-z0-9-]+\.md$')
LAYOUT = 'layout.json'
DEFAULT_LAYOUT = Path(__file__).resolve().parent.parent / 'claude' / 'board.layout.json'


def parse(path):
    text = path.read_text(encoding='utf-8').replace('\r\n', '\n')
    m = re.match(r'^---\n(.*?)\n---\n(.*)$', text, re.S)
    if not m:
        raise ValueError('no front matter')
    card = {}
    for line in m.group(1).splitlines():
        key, _, value = line.partition(':')
        value = value.strip()
        if value.startswith('[') and value.endswith(']'):
            value = [v.strip() for v in value[1:-1].split(',') if v.strip()]
        if isinstance(value, str) and len(value) > 1 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        card[key.strip()] = value
    body = m.group(2)
    logs = [l[2:].strip() for l in body.splitlines() if re.match(r'^- \d{4}-\d\d-\d\d', l)]
    card['last'] = logs[-1] if logs else ''
    card['body'] = body.strip()
    return card


def read_layout(cards_dir):
    path = cards_dir / LAYOUT
    if not path.exists():
        cards_dir.mkdir(parents=True, exist_ok=True)
        path.write_text(DEFAULT_LAYOUT.read_text(encoding='utf-8'), encoding='utf-8', newline='\n')
        print(f'no {LAYOUT} in {cards_dir}: wrote the Studio default one there', file=sys.stderr)
    return json.loads(path.read_text(encoding='utf-8'))


def card_paths(cards_dir, layout):
    folders = sorted(set(layout.get('folders', {}).values()))
    paths = [*cards_dir.glob('*.md'), *(p for f in folders for p in (cards_dir / f).glob('*.md'))]
    return sorted((p for p in paths if p.name != 'README.md'), key=lambda p: p.name)


def file_card(path, status, cards_dir, layout):
    folders = layout.get('folders', {})
    folder = cards_dir / folders[status] if status in folders else cards_dir
    if path.parent == folder:
        return path
    text = path.read_text(encoding='utf-8')
    depth = len(path.parent.relative_to(cards_dir).parts)
    new_depth = len(folder.relative_to(cards_dir).parts)
    text = re.sub(r'\]\(((?:\.\./)+)', lambda m: '](' + '../' * (len(m.group(1)) // 3 - depth + new_depth), text)
    folder.mkdir(exist_ok=True)
    target = folder / path.name
    target.write_text(text, encoding='utf-8', newline='\n')
    path.unlink()
    return target


def read_cards(cards_dir, layout):
    cards, problems = {}, []
    fields = layout.get('fields', {})
    required = layout.get('required', [])
    for path in card_paths(cards_dir, layout):
        m = NAME.match(path.name)
        if not m:
            problems.append(f'{path.name}: name is not <number>-<slug>.md')
            continue
        number = int(m.group(1))
        try:
            card = parse(path)
        except ValueError as error:
            problems.append(f'{path.name}: {error}')
            continue
        path = file_card(path, card.get('status'), cards_dir, layout)
        card['file'] = path.relative_to(cards_dir).as_posix()
        if number in cards:
            problems.append(f'{card["file"]}: number {number} also used by {cards[number]["file"]}')
        for field, values in fields.items():
            if (field in required or card.get(field)) and card.get(field) not in values:
                problems.append(f'{path.name}: {field} {card.get(field)!r} not in {values}')
        cards[number] = card
    for card in cards.values():
        for need in card.get('needs') or []:
            if not need.isdigit() or int(need) not in cards:
                problems.append(f'{card["file"]}: needs {need}, which is not a card')
    return cards, problems


class Board:
    def __init__(self, cards_dir, out, layout, scene_page=None):
        self.layout = layout
        self.scene_page = scene_page
        self.cards, self.problems = read_cards(cards_dir, layout)
        self.finished = layout.get('finished', ['done'])
        self.link_base = Path(os.path.relpath(cards_dir.resolve(), out.resolve().parent)).as_posix()
        self.path_base = Path(os.path.relpath(cards_dir.resolve(), Path.cwd())).as_posix()

    def after(self, card):
        return [n for n in card.get('needs') or [] if n.isdigit() and int(n) in self.cards and self.cards[int(n)].get('status') not in self.finished]

    def tags(self, card):
        return [card[field] for field in self.layout.get('tags', []) if card.get(field)]

    def chosen(self, section):
        def fits(card):
            if any(card.get(field) not in values for field, values in section.get('match', {}).items()):
                return False
            if any(card.get(field) in values for field, values in section.get('exclude', {}).items()):
                return False
            needs = section.get('needs')
            if needs == 'open' and not self.after(card) or needs == 'met' and self.after(card):
                return False
            return True
        picked = sorted(((n, c) for n, c in self.cards.items() if fits(c)), reverse=section.get('order') == 'newest')
        return picked[:section['limit']] if 'limit' in section else picked

    def line(self, number, card):
        open_needs = self.after(card)
        suffix = f" · after {', '.join('#' + n for n in open_needs)}" if open_needs else ''
        place = f" · [{card['node']}]({self.place(card)})" if self.place(card) else ''
        return f"- **#{number}** [{card['title']}]({self.link_base}/{card['file']}) · {' / '.join(self.tags(card))}{place}{suffix}"

    def place(self, card):
        return f"{self.scene_page}?node={quote(card['node'], safe='/')}" if self.scene_page and card.get('node') else ''

    def table(self, section):
        rows_field, columns_field = section['rows'], section['columns']
        columns = self.layout['fields'][columns_field]
        names = sorted({c.get(rows_field, '') for c in self.cards.values() if c.get(columns_field)})
        rows = []
        for name in names:
            marks = []
            for column in columns:
                here = [c for c in self.cards.values() if c.get(rows_field, '') == name and c.get(columns_field) == column]
                marks.append('' if not here else section['finished'] if all(c.get('status') in self.finished for c in here) else section['open'])
            rows.append((name, marks))
        return columns, rows

    def markdown(self):
        out = [f'# {self.layout["title"]}', '', self.layout['intro'], '']
        for section in self.layout['sections']:
            kind = section.get('kind', 'cards')
            if kind == 'cards':
                chosen = self.chosen(section)
                heading = section.get('heading', '{title} ({count})').format(title=section['title'], count=len(chosen))
                out += [f'## {heading}', '']
                out += [self.line(n, c) for n, c in chosen] or ([section['empty']] if 'empty' in section else [])
                out.append('')
            elif kind == 'count':
                out += [section['text'].format(count=len(self.chosen(section))), '']
            elif kind == 'table':
                columns, rows = self.table(section)
                if rows:
                    out += [f'## {section["title"]}', '', f'| {section["corner"]} | ' + ' | '.join(columns) + ' |', '|---|' + '---|' * len(columns)]
                    out += [f'| {name} | ' + ' | '.join(marks) + ' |' for name, marks in rows]
                    out.append('')
        return '\n'.join(out)

    def later(self, path):
        later = self.layout['later']
        heading = later['heading']
        chosen = self.chosen(later)
        notes = path.read_text(encoding='utf-8').split(heading)[0].rstrip('\n') if path.exists() else ''
        lines = '\n'.join(self.line(n, c) for n, c in chosen)
        path.write_text(notes + f'\n\n{heading}\n\n{later["intro"]}\n\n' + lines + '\n', encoding='utf-8', newline='\n')

    def entry(self, number, card):
        return {
            'number': number, 'title': card['title'], 'tags': self.tags(card),
            'status': card.get('status', ''), 'where': card.get('where', ''), 'track': card.get('track', ''),
            'needs': card.get('needs') or [], 'after': self.after(card),
            'file': f"{self.path_base}/{card['file']}", 'last': card['last'],
            'body': card['body'], 'images': card.get('images') or [],
            'node': card.get('node', ''), 'place': self.place(card),
            'answered': card.get('answered') == 'yes',
            'finished': card.get('status') in self.finished,
        }

    def json(self):
        sections, notes, tables = [], [], []
        for section in self.layout['sections']:
            kind = section.get('kind', 'cards')
            if kind == 'cards':
                chosen = self.chosen(section)
                sections.append({'title': section['title'], 'folded': section.get('folded', False), 'cards': [self.entry(n, c) for n, c in chosen]})
            elif kind == 'count':
                notes.append(section['text'].format(count=len(self.chosen(section))))
            elif kind == 'table':
                columns, rows = self.table(section)
                if rows:
                    tables.append({'title': section['title'], 'corner': section['corner'], 'columns': columns, 'rows': [{'name': n, 'marks': m} for n, m in rows]})
        later = {n for n, _ in self.chosen(self.layout['later'])} if 'later' in self.layout else set()
        return {
            'sections': sections, 'notes': notes, 'tables': tables,
            'open': sum(1 for n, c in self.cards.items() if c.get('status') not in self.finished and n not in later),
            'total': len(self.cards), 'next': self.next_number(), 'problems': self.problems,
        }

    def next_number(self):
        return max(self.cards, default=0) + 1


def main():
    parser = argparse.ArgumentParser(description='Build the board page from its cards.')
    parser.add_argument('--cards', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--later', type=Path)
    parser.add_argument('--scene-page')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args()
    board = Board(args.cards, args.out, read_layout(args.cards), args.scene_page)
    if args.json:
        print(json.dumps(board.json()))
        return 0
    args.out.write_text(board.markdown(), encoding='utf-8', newline='\n')
    if args.later and 'later' in board.layout:
        board.later(args.later)
    print(f'wrote {args.out.name}: {len(board.cards)} cards, next number {board.next_number()}')
    answered = sorted(n for n, c in board.cards.items() if c.get('answered') == 'yes')
    if answered:
        print('answered on the board:', ', '.join(f'#{n}' for n in answered))
    for problem in board.problems:
        print('problem:', problem)
    return 1 if board.problems else 0


if __name__ == '__main__':
    sys.exit(main())
