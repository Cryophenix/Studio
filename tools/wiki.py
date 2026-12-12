import argparse
import json
import re
import sys
from pathlib import Path

ROOT = WIKI = WIKI_NAME = CATALOGUE = ICONS = PEOPLE = MAKE = DECISIONS = None
TIERS = {}
COMMAND = None
INDEX = 'README.md'
DIRECTION_QUESTIONS = True
SETTINGS_FILE = 'wiki.json'
GATHERED = {'open.md', 'to-make.md'}
RECORD = re.compile(r'^(\d{4})-[a-z0-9-]+\.md$')
RECORD_KEYS = {'by', 'date', 'supersedes'}
BY = {'user': 'the user', 'claude': 'Claude'}
IN = {'slice': 'slice', 'game': 'full game', 'maybe': 'proposed', 'aside': 'set aside', 'dropped': 'dropped'}
STATUS = {'test': 'test content', 'direction': 'direction'}
KEYS = {'in', 'status', 'picture', 'data', 'tier', 'people', 'role', 'icons', 'from'}
TOOLS = {'image': 'Pictures', 'model': 'Models', 'sound': 'Sounds'}
SETTINGS = {'ratio', 'ref', 'from', 'seconds', 'note'}
QUESTION = re.compile(r'^\s*[-*] \[ \] (.+)$')
LINK = re.compile(r'(?<!!)\[[^\]]*\]\(([^)\s#]+)(?:#[^)\s]*)?\)')
FENCE = re.compile(r'^```(\S*)\s*(.*)$')


def front(text):
    m = re.match(r'^---\n(.*?)\n---\n(.*)$', text, re.S)
    if not m:
        return {}, text
    meta = {}
    for line in m.group(1).splitlines():
        key, _, value = line.partition(':')
        if key.strip():
            meta[key.strip()] = value.strip()
    return meta, m.group(2)


def title_of(file, body):
    m = re.search(r'^#\s+(.+)$', body, re.M)
    return m.group(1).strip() if m else file.stem.replace('-', ' ')


def read_page(path):
    meta, body = front(path.read_text(encoding='utf-8').replace('\r\n', '\n'))
    rel = path.relative_to(WIKI).as_posix()
    page = {'path': path, 'rel': rel, 'meta': meta, 'body': body, 'title': title_of(path, body)}
    page['questions'], page['makes'], page['links'] = [], [], []
    prompts = MAKE / rel if MAKE else None
    text = body + ('\n' + prompts.read_text(encoding='utf-8').replace('\r\n', '\n') if prompts and prompts.exists() else '')
    section, lines, i = page['title'], text.split('\n'), 0
    while i < len(lines):
        line = lines[i]
        fence = FENCE.match(line)
        if fence:
            block = []
            i += 1
            while i < len(lines) and not lines[i].startswith('```'):
                block.append(lines[i])
                i += 1
            i += 1
            if fence.group(1) == 'make':
                page['makes'].append(make_block(fence.group(2), block, section))
            continue
        heading = re.match(r'^#{2,6}\s+(.+)$', line)
        if heading:
            section = heading.group(1).strip()
        question = QUESTION.match(line)
        if question:
            page['questions'].append((section, question.group(1).strip()))
        page['links'] += LINK.findall(line)
        i += 1
    return page


def make_block(head, lines, section):
    tool, _, out = head.partition(' ')
    block = {'tool': tool, 'out': out.strip(), 'section': section, 'settings': [], 'prompt': ''}
    at = 0
    while at < len(lines) and lines[at].strip():
        key, _, value = lines[at].partition(':')
        block['settings'].append((key.strip(), value.strip()))
        at += 1
    block['prompt'] = '\n'.join(lines[at:]).strip()
    return block


def made(block):
    return bool(block['out']) and (ROOT / block['out']).exists()


def problems_of(page, known):
    found = []
    where = f'{WIKI_NAME}/{page["rel"]}'
    keys = RECORD_KEYS if is_record(page) else KEYS
    for key, value in page['meta'].items():
        if key not in keys:
            found.append(f'{where}: unknown setting {key!r}')
        elif key == 'in' and value not in IN:
            found.append(f'{where}: in {value!r} is not one of {list(IN)}')
        elif key == 'status' and value not in STATUS:
            found.append(f'{where}: status {value!r} is not one of {list(STATUS)}')
        elif key == 'tier' and value not in TIERS:
            found.append(f'{where}: tier {value!r} is not one of {list(TIERS)}')
        elif key == 'people' and not (PEOPLE and (WIKI / PEOPLE / f'{value}.md').exists()):
            found.append(f'{where}: people {value!r} has no page in {PEOPLE or "the people folder"} ({SETTINGS_FILE})')
        elif key == 'icons' and (missing := [i for i in re.split(r',\s*', value) if i and not (ICONS and (ROOT / ICONS / f'{i}.svg').exists())]):
            found.append(f'{where}: icons {missing} are not in {ICONS.as_posix() + "/" if ICONS else "the icons folder"} ({SETTINGS_FILE})')
        elif key == 'from' and (missing := [f for f in re.split(r',\s*', value) if f and not (page['path'].parent / f'{f}.md').exists()]):
            found.append(f'{where}: from {missing} has no page beside it')
        elif key in ('picture', 'data') and not (ROOT / value).exists():
            found.append(f'{where}: {key} {value} does not exist')
    quiet = {'test': 'test'} if DIRECTION_QUESTIONS else STATUS
    if page['meta'].get('status') in quiet and page['questions']:
        found.append(f'{where}: a {quiet[page["meta"]["status"]]} page carries no open question ({len(page["questions"])} found)')
    for href in page['links']:
        if re.match(r'^[a-z]+:', href):
            continue
        target = (page['path'].parent / href).resolve()
        if href.endswith('.md') and not target.exists() and target.name not in GATHERED:
            found.append(f'{where}: link to {href}, which does not exist')
    for block in page['makes']:
        if block['tool'] not in TOOLS:
            found.append(f'{where}: make block with unknown tool {block["tool"]!r}')
        if not block['out']:
            found.append(f'{where}: make block without the file it is saved as')
        elif block['out'] in known:
            found.append(f'{where}: {block["out"]} is also made by {WIKI_NAME}/{known[block["out"]]}')
        else:
            known[block['out']] = page['rel']
        if not block['prompt']:
            found.append(f'{where}: make block for {block["out"]} has no prompt')
        for key, value in block['settings']:
            if key not in SETTINGS:
                found.append(f'{where}: make block for {block["out"]}: unknown setting {key!r}')
            elif key in ('ref', 'from') and not (ROOT / value).exists() and not any(b['out'] == value for b in page['makes']):
                found.append(f'{where}: make block for {block["out"]}: {key} {value} does not exist')
    return found


def folders_of(pages):
    names = sorted({p['rel'].split('/')[0] for p in pages if '/' in p['rel']})
    return [''] + names


def folder_title(pages, folder):
    if not folder:
        return 'The game'
    index = next((p for p in pages if p['rel'] == f'{folder}/{INDEX}'), None)
    return index['title'] if index else folder


def in_folder(pages, folder):
    if not folder:
        return [p for p in pages if '/' not in p['rel'] and p['rel'] != 'README.md']
    return sorted((p for p in pages if p['rel'].startswith(folder + '/') and not p['rel'].endswith(f'/{INDEX}')), key=lambda p: p['title'])


def asked_in(pages, folder):
    index = next((x for x in pages if x['rel'] == (f'{folder}/{INDEX}' if folder else 'README.md')), None)
    return [p for p in [index] + in_folder(pages, folder) if p and p['questions']]


def questions_by_folder(pages, everything, level):
    out = []
    for folder in folders_of(pages):
        group = asked_in(pages, folder)
        if not group:
            continue
        out += [f'{"#" * level} {folder_title(everything, folder)}', '']
        for page in group:
            out.append(f'{"#" * (level + 1)} [{page["title"]}]({page["rel"]})')
            out.append('')
            for section, question in page['questions']:
                prefix = '' if section in ('Open', page['title']) else f'{section}: '
                out.append(f'- {prefix}{question}')
            out.append('')
    return out


def write_open(pages):
    design = [p for p in pages if not p['meta'].get('status')]
    if not DIRECTION_QUESTIONS:
        total = sum(len(p['questions']) for p in design)
        out = ['# Open questions', '',
               f'Every question the current phase needs from the user, gathered by `{COMMAND}`. Do not edit this page: answer on the page the question comes from, then run the tool again. Test and direction pages carry no question.', '',
               f'{total} questions, on {sum(1 for p in design if p["questions"])} pages.', '']
        out += questions_by_folder(design, pages, 3)
        (WIKI / 'open.md').write_text('\n'.join(out).rstrip() + '\n', encoding='utf-8', newline='\n')
        return f'{total} open questions'
    directions = [p for p in pages if p['meta'].get('status') == 'direction']
    count = lambda group: sum(len(p['questions']) for p in group)
    asking = lambda group: sum(1 for p in group if p['questions'])
    out = ['# Open questions', '',
           f'Every question still open in the wiki, gathered by `{COMMAND}`. Do not edit this page: answer on the page the question comes from, then run the tool again. Test content carries no question.', '',
           f'{count(design)} questions on the game design, on {asking(design)} pages; {count(directions)} more on directions not worked out yet, on {asking(directions)} pages.', '']
    out += ['## The game design', ''] + questions_by_folder(design, pages, 3)
    if count(directions):
        out += ['## Directions, not worked out yet', ''] + questions_by_folder(directions, pages, 3)
    (WIKI / 'open.md').write_text('\n'.join(out).rstrip() + '\n', encoding='utf-8', newline='\n')
    return f'{count(design)} open questions on the game design, {count(directions)} on directions'


def wanted_props():
    props = []
    if not CATALOGUE:
        return props
    for path in sorted((ROOT / CATALOGUE).glob('*.json')):
        try:
            entry = json.loads(path.read_text(encoding='utf-8'))
        except json.JSONDecodeError:
            continue
        if entry.get('status') == 'wanted':
            props.append((path.stem, entry))
    return props


def write_to_make(pages):
    blocks = [(page, block) for page in pages for block in page['makes']]
    waiting = [(page, block) for page, block in blocks if not made(block)]
    props = wanted_props()
    out = ['# To make', '',
           f'Every picture, model and sound the wiki asks for and that does not exist yet, gathered by `{COMMAND}`. Do not edit this page: {prompts_home()}. A line leaves this page once its file exists.', '',
           f'{len(waiting)} to make, {len(blocks) - len(waiting)} made; {len(props)} props wanted in the catalogue.', '']
    for tool, heading in TOOLS.items():
        group = [(p, b) for p, b in waiting if b['tool'] == tool]
        if not group:
            continue
        out += [f'## {heading} ({len(group)})', '']
        for page, block in group:
            out.append(f'### {block["out"]}')
            out.append('')
            out.append(f'For [{page["title"]}]({page["rel"]}).')
            out.append('')
            for key, value in block['settings']:
                out.append(f'- {key}: `{value}`' if key in ('ref', 'from') else f'- {key}: {value}')
            if block['settings']:
                out.append('')
            out += ['```text', block['prompt'], '```', '']
    if props:
        out += [f'## Props wanted in the catalogue ({len(props)})', '', f'The records of `{CATALOGUE.as_posix()}/` with `status: wanted`.', '']
        for name, entry in props:
            prompt = (entry.get('request') or {}).get('prompt', '')
            out.append(f'- **{name}**: {entry.get("label", "")}. {prompt}')
        out.append('')
    (WIKI / 'to-make.md').write_text('\n'.join(out).rstrip() + '\n', encoding='utf-8', newline='\n')
    return len(waiting)


def thumb_of(page):
    picture = page['meta'].get('picture')
    return f'![]({Path("../" * (page["rel"].count("/") + 1)).as_posix()}/{picture})' if picture else ''


def link_of(page):
    return f'[{page["title"]}]({page["rel"].split("/", 1)[1]})'


def plain_rows(pages):
    rows = ['| | Page | In | Status | Open | Made |', '|---|---|---|---|---|---|']
    for page in pages:
        makes = page['makes']
        done = sum(made(b) for b in makes)
        rows.append(f'| {thumb_of(page)} | {link_of(page)} | {IN.get(page["meta"].get("in", ""), "")} | {STATUS.get(page["meta"].get("status", ""), "")} | {len(page["questions"]) or ""} | {f"{done} of {len(makes)}" if makes else ""} |')
    return rows


def people_title(pages, name):
    page = next((p for p in pages if p['rel'] == f'{PEOPLE}/{name}.md'), None)
    return page['title'] if page else name


def tier_rows(pages, everything):
    tiers = list(TIERS) + ['']
    peoples = [''] + sorted({p['meta']['people'] for p in pages if p['meta'].get('people')})
    label = lambda tier: TIERS[tier] if tier else 'No tier yet'
    owner = lambda name: f'[{people_title(everything, name)}](../{PEOPLE}/{name}.md)' if name else 'Shared'
    rows = ['Each class by its people and its tier, from the `tier`, `people` and `role` lines of its page. A tier on a proposed class is a proposal too.', '',
            '### At a glance', '',
            '| | ' + ' | '.join(label(t) for t in tiers) + ' |', '|---' * (len(tiers) + 1) + '|']
    for name in peoples:
        cells = [', '.join(link_of(p) for p in pages if p['meta'].get('people', '') == name and p['meta'].get('tier', '') == tier) for tier in tiers]
        rows.append(f'| {owner(name)} | ' + ' | '.join(cells) + ' |')
    for tier in tiers:
        chosen = [p for p in pages if p['meta'].get('tier', '') == tier]
        if not chosen:
            continue
        chosen.sort(key=lambda p: (peoples.index(p['meta'].get('people', '')), p['title']))
        rows += ['', f'### {label(tier)}', '', '| | Class | People | Role | In | Open |', '|---|---|---|---|---|---|']
        for page in chosen:
            rows.append(f'| {thumb_of(page)} | {link_of(page)} | {owner(page["meta"].get("people", ""))} | {page["meta"].get("role", "")} | {IN.get(page["meta"].get("in", ""), "")} | {len(page["questions"]) or ""} |')
    return rows


def write_indexes(pages):
    for folder in folders_of(pages):
        if not folder or WIKI / folder == DECISIONS:
            continue
        index = WIKI / folder / INDEX
        head = index.read_text(encoding='utf-8').replace('\r\n', '\n') if index.exists() else f'# {folder}\n\n'
        head = re.split(r'^## Pages\s*$', head, maxsplit=1, flags=re.M)[0].rstrip()
        listed = in_folder(pages, folder)
        rows = tier_rows(listed, pages) if any(p['meta'].get('tier') for p in listed) else plain_rows(listed)
        index.write_text(head + '\n\n## Pages\n\n' + '\n'.join(rows) + '\n', encoding='utf-8', newline='\n')


def prompts_home():
    return f'the prompts live in `{relative(MAKE)}/`, one file beside each page' if MAKE else 'the prompts live on the pages they come from'


def relative(path):
    return path.relative_to(ROOT).as_posix() if path.is_relative_to(ROOT) else path.as_posix()


def is_record(page):
    return bool(DECISIONS) and page['path'].parent == DECISIONS


def read_records():
    records, problems = {}, []
    if not DECISIONS:
        return records, problems
    for path in sorted(DECISIONS.glob('*.md')):
        if path.name == INDEX:
            continue
        where = f'{relative(DECISIONS)}/{path.name}'
        m = RECORD.match(path.name)
        if not m:
            problems.append(f'{where}: name is not <four digits>-<slug>.md')
            continue
        meta, body = front(path.read_text(encoding='utf-8').replace('\r\n', '\n'))
        number = int(m.group(1))
        supersedes = [s.strip() for s in meta.get('supersedes', '').strip('[]').split(',') if s.strip()]
        record = {'number': number, 'file': path.name, 'title': title_of(path, body), 'by': meta.get('by', ''),
                  'date': meta.get('date', ''), 'supersedes': supersedes, 'superseded_by': None}
        if number in records:
            problems.append(f'{where}: number {number} also used by {records[number]["file"]}')
        if record['by'] not in BY:
            problems.append(f'{where}: by {record["by"]!r} is not one of {list(BY)}')
        if not re.match(r'^\d{4}-\d{2}-\d{2}$', record['date']):
            problems.append(f'{where}: date {record["date"]!r} is not YYYY-MM-DD')
        records[number] = record
    for record in records.values():
        for old in record['supersedes']:
            if not old.isdigit() or int(old) not in records:
                problems.append(f'{relative(DECISIONS)}/{record["file"]}: supersedes {old}, which is not a record')
            else:
                records[int(old)]['superseded_by'] = record['number']
    return records, problems


def write_decisions(records):
    def row(r):
        return f'- [{r["number"]:04d}]({r["file"]}) {r["title"]} ({BY.get(r["by"], r["by"])}, {r["date"]})'
    current = [r for r in records.values() if r['superseded_by'] is None]
    old = [r for r in records.values() if r['superseded_by'] is not None]
    out = ['# Decisions', '',
           f'Every decision record, gathered by `{COMMAND}`. Do not edit this page. A record is never edited: a new one supersedes it (rules in `{WIKI_NAME}/README.md`).', '',
           f'## Current ({len(current)})', ''] + [row(r) for r in sorted(current, key=lambda r: -r['number'])] + ['']
    if old:
        out += [f'## Superseded ({len(old)})', ''] + [row(r) + f', by [{r["superseded_by"]:04d}]({records[r["superseded_by"]]["file"]})' for r in sorted(old, key=lambda r: -r['number'])] + ['']
    DECISIONS.mkdir(exist_ok=True)
    (DECISIONS / INDEX).write_text('\n'.join(out).rstrip() + '\n', encoding='utf-8', newline='\n')


def stale_links(pages, records):
    found = []
    by_file = {r['file']: r for r in records.values()}
    for page in pages:
        if is_record(page):
            continue
        for href in page['links']:
            target = (page['path'].parent / href).resolve()
            record = by_file.get(target.name) if target.parent == DECISIONS else None
            if record and record['superseded_by'] is not None:
                found.append(f'{WIKI_NAME}/{page["rel"]}: links record {record["number"]:04d}, superseded by {record["superseded_by"]:04d}')
    return found


def lonely_prompts():
    if not MAKE or not MAKE.exists():
        return []
    return [f'{relative(MAKE)}/{p.relative_to(MAKE).as_posix()}: no wiki page beside it' for p in sorted(MAKE.rglob('*.md')) if not (WIKI / p.relative_to(MAKE)).exists()]


def configure():
    global ROOT, WIKI, WIKI_NAME, CATALOGUE, ICONS, PEOPLE, TIERS, COMMAND, INDEX, MAKE, DECISIONS, DIRECTION_QUESTIONS
    parser = argparse.ArgumentParser(description='Build the gathered pages of a wiki and check every page.')
    parser.add_argument('--wiki', required=True, type=Path)
    parser.add_argument('--root', default=Path('.'), type=Path)
    args = parser.parse_args()
    ROOT = args.root.resolve()
    WIKI = (ROOT / args.wiki).resolve()
    WIKI_NAME = WIKI.relative_to(ROOT).as_posix() if WIKI.is_relative_to(ROOT) else WIKI.name
    settings_path = WIKI / SETTINGS_FILE
    settings = json.loads(settings_path.read_text(encoding='utf-8')) if settings_path.exists() else {}
    CATALOGUE = Path(settings['catalogue']) if settings.get('catalogue') else None
    ICONS = Path(settings['icons']) if settings.get('icons') else None
    PEOPLE = settings.get('people')
    TIERS = settings.get('tiers', {})
    COMMAND = settings.get('command', 'node studio/bin/studio.mjs wiki')
    INDEX = settings.get('index', 'README.md')
    MAKE = ROOT / settings['make'] if settings.get('make') else None
    DECISIONS = WIKI / settings['decisions'] if settings.get('decisions') else None
    DIRECTION_QUESTIONS = settings.get('directionQuestions', True)
    if DECISIONS:
        GATHERED.add(f'{settings["decisions"]}/{INDEX}')


def main():
    configure()
    paths = [p for p in sorted(WIKI.rglob('*.md')) if p.relative_to(WIKI).as_posix() not in GATHERED]
    pages = [read_page(p) for p in paths]
    records, problems = read_records()
    if DECISIONS:
        write_decisions(records)
    known = {}
    for page in pages:
        problems += problems_of(page, known)
    problems += stale_links(pages, records) + lonely_prompts()
    write_indexes(pages)
    pages = [read_page(p) for p in paths]
    questions = write_open(pages)
    waiting = write_to_make(pages)
    tests = sum(1 for p in pages if p['meta'].get('status') == 'test')
    decided = f', {len(records)} decisions, next record {max(records, default=0) + 1:04d}' if DECISIONS else ''
    print(f'wiki: {len(pages)} pages ({tests} of test content), {questions}, {waiting} to make{decided}')
    for problem in problems:
        print('  ' + problem)
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main())
