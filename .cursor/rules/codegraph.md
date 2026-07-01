# CodeGraph — Structural Code Intelligence

Pre-built code graph for this C# codebase. Use `codegraph` instead of
grepping for code structure — ~4× fewer tokens.

> **Use CLI commands** — they have zero schema overhead and work with any agent.
> MCP is available as an alternative for IDE-only contexts.

## Strategy

1. Read `.codegraph/BRIEF.md` or `.codegraph/REPORT.md` first (free overview)
2. `codegraph list assemblies` to scope
3. `codegraph query <symbol> --depth 1 --format compact` for relationships
4. Add `--kind calls|resolves-to|implements` to filter edges
5. Only grep/view for method bodies

## Commands

```bash
codegraph brief                                          # generate BRIEF.md orientation
codegraph query <symbol> --depth 1 --format compact      # relationships
codegraph query <symbol> --depth 3 --kind calls          # call chains
codegraph query I<Name> --kind resolves-to               # DI wiring
codegraph list assemblies                                 # project overview
codegraph search <term>                                   # fuzzy symbol search
codegraph explain <symbol>                                # full deep-dive
codegraph impact <symbol>                                 # blast radius
codegraph test-impact <symbol>                            # test coverage
codegraph report                                          # full report
```

## Edge Kinds

`calls`, `inherits`, `implements`, `depends-on`, `resolves-to`,
`covers`, `covered-by`, `references`, `overrides`, `contains`

## Key Flags

`--json` machine-readable output | `--depth <n>` BFS depth |
`--kind <type>` edge filter | `--format compact` minimal tokens |
`--budget <n>` token cap | `--mode focused` high-signal only

## Exit Codes

`0` success | `1` error | `2` no results found