"""Maximum support assignment for small connected groups of disputed labels."""
from functools import lru_cache
from collections import defaultdict


def stable_claims(options, margin=.12):
    owners = defaultdict(set)
    for i, choices in options.items():
        for tag in choices:
            owners[tag].add(i)
    remaining = set(options)
    while remaining:
        todo = [remaining.pop()]
        group = []
        while todo:
            i = todo.pop()
            group.append(i)
            for tag in options[i]:
                new = owners[tag] & remaining
                remaining.difference_update(new)
                todo.extend(new)
        # Leave unusually complex conflicts for review. Bound the search cost
        # by the total number of possible choices, including abstention.
        size = 1
        for i in group:
            size *= len(options[i])+1
        if size > 50000:
            continue
        yield from solve(group, options, margin)


def solve(group, options, margin):
    @lru_cache(None)
    def optimum(pos, used, forbidden):
        if pos == len(group):
            return 0., ()
        i = group[pos]
        best, path = optimum(pos+1, used, forbidden)
        for tag, support in options[i].items():
            if tag in used or (i, tag) == forbidden:
                continue
            value, rest = optimum(pos+1, used | {tag}, forbidden)
            if value + support > best:
                best, path = value + support, ((i, tag),) + rest
        return best, path

    value, path = optimum(0, frozenset(), None)
    for edge in path:
        alternative, _ = optimum(0, frozenset(), edge)
        if value - alternative >= margin:
            yield edge
        optimum.cache_clear()
