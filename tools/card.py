import argparse
import datetime
import re
import sys
import unicodedata
from pathlib import Path

from board import NAME, card_paths, file_card, read_layout

FRONT = re.compile(r'^---\n(.*?)\n---\n(.*)$', re.S)


def slug_of(words):
    plain = unicodedata.normalize('NFD', words.lower()).encode('ascii', 'ignore').decode()
    parts = re.findall(r'[a-z0-9]+', plain)
    out = []
    for part in parts:
        if len('-'.join(out + [part])) > 50:
            break
        out.append(part)
    return '-'.join(out) or 'card'


def numbers(cards_dir, layout):
    return {int(m.group(1)): path for path in card_paths(cards_dir, layout) if (m := NAME.match(path.name))}


def find(cards_dir, layout, number):
    path = numbers(cards_dir, layout).get(number)
    if not path:
        sys.exit(f'no card #{number} in {cards_dir}')
    return path


def split(path):
    m = FRONT.match(path.read_text(encoding='utf-8').replace('\r\n', '\n'))
    if not m:
        sys.exit(f'{path.name}: no front matter')
    return m.group(1).split('\n'), m.group(2)


def write(path, front, body):
    path.write_text('---\n' + '\n'.join(front) + '\n---\n' + body.rstrip() + '\n', encoding='utf-8', newline='\n')


def with_log(body, text):
    body = body.rstrip()
    if not re.search(r'^## Log$', body, re.M):
        body += '\n\n## Log'
    return body + f'\n- {datetime.date.today().isoformat()}: {text.strip()}'


def check(layout, field, value):
    values = layout.get('fields', {}).get(field)
    if values is not None and value not in values:
        sys.exit(f'{field} {value!r} not in {values}')


def new(args, layout):
    check(layout, 'status', args.status)
    fields = [('title', args.title), ('status', args.status)]
    for pair in args.field or []:
        key, _, value = pair.partition('=')
        check(layout, key, value)
        fields.append((key, value))
    if args.needs:
        fields.append(('needs', '[' + ', '.join(args.needs.split(',')) + ']'))
    number = max(numbers(args.cards, layout), default=0) + 1
    folder = layout.get('folders', {}).get(args.status)
    path = (args.cards / folder if folder else args.cards) / f'{number:03d}-{args.slug or slug_of(args.title)}.md'
    path.parent.mkdir(exist_ok=True)
    body = (args.body or '') + '\n\n## Log'
    if args.log:
        body = with_log(body, args.log)
    write(path, [f'{key}: {value}' for key, value in fields], body.lstrip('\n'))
    print(path.as_posix())


def log(args, layout):
    path = find(args.cards, layout, args.number)
    front, body = split(path)
    write(path, front, with_log(body, args.text))
    print(path.as_posix())


def status(args, layout):
    check(layout, 'status', args.status)
    path = find(args.cards, layout, args.number)
    front, body = split(path)
    front = [f'status: {args.status}' if line.startswith('status:') else line for line in front]
    if args.log:
        body = with_log(body, args.log)
    write(path, front, body)
    print(file_card(path, args.status, args.cards, layout).as_posix())


def main():
    parser = argparse.ArgumentParser(description='Make a card, log on a card, or change its status.')
    parser.add_argument('--cards', required=True, type=Path)
    verbs = parser.add_subparsers(dest='verb', required=True)
    make = verbs.add_parser('new')
    make.add_argument('title')
    make.add_argument('--status', required=True)
    make.add_argument('--field', action='append', metavar='KEY=VALUE')
    make.add_argument('--needs', metavar='N,N')
    make.add_argument('--slug')
    make.add_argument('--body')
    make.add_argument('--log')
    make.set_defaults(run=new)
    note = verbs.add_parser('log')
    note.add_argument('number', type=int)
    note.add_argument('text')
    note.set_defaults(run=log)
    change = verbs.add_parser('status')
    change.add_argument('number', type=int)
    change.add_argument('status')
    change.add_argument('--log')
    change.set_defaults(run=status)
    args = parser.parse_args()
    args.run(args, read_layout(args.cards))


if __name__ == '__main__':
    main()
