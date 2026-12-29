import { describe, expect, it } from 'vitest'
import { readSync } from 'to-vfile'
import { VFile } from 'vfile'

import { addChanges } from '../src/index.js'

describe('add-changes', () => {
  it('add new changes', async () => {
    const file = await addChanges(readSync(`${import.meta.dirname}/__files__/used.md`), {
      changes: [
        { action: 'Security', value: 'alguna cosa' },
        {
          action: 'Changed',
          value: 'vaaamos',
          group: 'package2',
        },
        {
          version: '0.0.1',
          action: 'Fixed',
          value: 'fixed algo viejo',
          group: 'package1',
        },
      ],
    })

    expect(file.toString()).toMatchSnapshot()
  })

  it('preserves short prefaces, release intro text, and non-version link definitions', async () => {
    const file = new VFile({
      path: 'CHANGELOG.md',
      value: `# Changelog

## [Unreleased]

## [1.0.0] - 2026-01-01

First stable release. Upgrading from 0.x needs a config change, see below.

### Added

- Plugin API, thanks to [@alice].
- Follows [SemVer].

[unreleased]: https://github.com/o/r/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/o/r/releases/tag/v1.0.0
[@alice]: https://github.com/alice
[SemVer]: https://semver.org
`,
    })

    await addChanges(file, { changes: [{ action: 'Fixed', value: 'Crash on start' }] })
    const output = String(file.value)

    // Headings should not be duplicated when preface has fewer than two paragraphs
    expect(output.match(/^## \[Unreleased\]/gm)).toHaveLength(1)
    expect(output.match(/^## \[1\.0\.0\] - 2026-01-01/gm)).toHaveLength(1)

    // Release intro text should be preserved
    expect(output).toContain(
      'First stable release. Upgrading from 0.x needs a config change, see below.'
    )

    // Non-version link definitions should be preserved
    expect(output).toContain('[@alice]: https://github.com/alice')
    expect(output.toLowerCase()).toContain('[semver]: https://semver.org')

    // New change should be added under Unreleased
    expect(output).toContain('### Fixed')
    expect(output).toContain('- Crash on start')
  })
})
