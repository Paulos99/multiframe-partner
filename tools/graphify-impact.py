#!/usr/bin/env python3
"""Какие модули заденет правка: читает graphify-out/graph.json (собирается командой
`graphify update .`, ключ модели не нужен) и для указанных файлов печатает:
  - кто их импортирует (затронуты напрямую);
  - что импортируют они сами (от чего зависят).
Вывод в Markdown, его можно вставить в раздел «Затронутые модули (Graphify)» design.md.

Пример: python3 tools/graphify-impact.py apps/web/src/partner/ProjectDesk.tsx
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

GRAPH = Path('graphify-out/graph.json')


def main(paths):
    if not GRAPH.exists():
        sys.exit('Нет graphify-out/graph.json. Запустите: graphify update .')
    g = json.loads(GRAPH.read_text(encoding='utf-8'))
    file_of = {n['id']: n.get('source_file') for n in g['nodes']}
    importers, imports = defaultdict(set), defaultdict(set)
    for e in g.get('links', g.get('edges', [])):
        if e.get('relation') not in ('imports_from', 'imports'):
            continue
        a, b = file_of.get(e['source']), file_of.get(e['target'])
        if a and b and a != b:
            imports[a].add(b)
            importers[b].add(a)
    built = g.get('built_at_commit') or '?'
    print(f'Граф Graphify, сборка с коммита `{str(built)[:8]}`.\n')
    touched = set()
    for p in paths:
        p = p.lstrip('./')
        touched.add(p)
        users = sorted(x for x in importers.get(p, ()) if x not in paths)
        deps = sorted(x for x in imports.get(p, ()) if not x.startswith('node_modules'))
        touched.update(users)
        print(f'### `{p}`')
        print('- Импортируют его: ' + (', '.join(f'`{x}`' for x in users) or 'никто'))
        print('- Сам зависит от: ' + (', '.join(f'`{x}`' for x in deps[:15]) or 'ничего') + ('' if len(deps) <= 15 else f' и ещё {len(deps) - 15}'))
        print()
    print(f'Итого затронуто модулей: {len(touched)}')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
