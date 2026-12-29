import { removePosition } from 'unist-util-remove-position'
import { select } from 'unist-util-select'
import type { Node } from 'unist'
import {
  createRoot,
  createPreface,
  createRelease,
  createAction,
  createGroup,
  createChange,
  type ReleaseProps,
} from '@geut/chast'

interface MdastNode extends Node, Record<string, unknown> {
  children?: MdastNode[]
  depth?: number
  value?: string
  identifier?: string
  label?: string
  url?: string
  type: string
  changes?: MdastNode
}

export function remarkToChan(): (tree: Node) => Node {
  return (tree) => {
    removePosition(tree, { force: true })
    const newTree = tree as unknown as MdastNode
    const preface = parsePreface(newTree)
    const { releases, extraDefinitions } = parseReleases(newTree)
    const nodes: Node[] = []
    if (preface) nodes.push(preface)
    nodes.push(...releases, ...extraDefinitions)
    return createRoot(nodes) as Node
  }
}

function parsePreface(tree: MdastNode): Node | null {
  const children = tree.children ?? []
  const firstReleaseIdx = children.findIndex(
    (node) => (node.type === 'heading' && node.depth === 2) || node.type === 'definition'
  )
  const value = firstReleaseIdx === -1 ? children : children.slice(0, firstReleaseIdx)

  if (value.length === 0) {
    return null
  }

  return createPreface(value as unknown as Record<string, unknown>[])
}

function parseReleases(tree: MdastNode): { releases: Node[]; extraDefinitions: Node[] } {
  const children = tree.children ?? []
  const definitions = children.filter((node) => node.type === 'definition')
  const usedDefinitionIds = new Set<string>()

  const headingIndices = children.reduce<number[]>((acc, node, idx) => {
    if (node.type === 'heading' && node.depth === 2) acc.push(idx)
    return acc
  }, [])

  const releases = headingIndices.map((fromIdx, i) => {
    const node = children[fromIdx]!
    const endIdx = headingIndices[i + 1] ?? children.length
    const sectionNodes = children
      .slice(fromIdx + 1, endIdx)
      .filter((n) => n.type !== 'definition')

    const firstActionIdx = sectionNodes.findIndex(
      (n) => n.type === 'heading' && n.depth === 3
    )
    const introNodes =
      firstActionIdx === -1 ? sectionNodes : sectionNodes.slice(0, firstActionIdx)
    const actionSection =
      firstActionIdx === -1 ? [] : sectionNodes.slice(firstActionIdx)

    const actions = actionSection
      .filter((n) => ['heading', 'list'].includes(n.type))
      .reduce<MdastNode[]>((result, next) => {
        if (next.type === 'heading') {
          result.push(next)
          return result
        }

        if (result.length > 0) {
          result[result.length - 1]!.changes = next
        }
        return result
      }, [])
      .filter((action) => action.changes)

    const props = parseHeadingRelease(node, definitions, usedDefinitionIds)
    if (props.identifier) {
      usedDefinitionIds.add(props.identifier.toLowerCase())
    }
    if (introNodes.length > 0) {
      props.description = introNodes
    }
    return createRelease(
      props,
      actions.map((action) => parseAction(action))
    )
  })

  const extraDefinitions = definitions.filter(
    (def) => !usedDefinitionIds.has((def.identifier ?? '').toLowerCase())
  )

  return { releases, extraDefinitions }
}

function parseHeadingRelease(
  heading: MdastNode,
  definitions: MdastNode[],
  usedDefinitionIds?: Set<string>
): ReleaseProps {
  const link = select(':root > linkReference', heading) as MdastNode | null
  const text = select(':root > text', heading) as MdastNode | null

  let identifier = ''
  let version = ''
  let date: string | null = null
  let url: string | null = null
  let unreleased = false
  let yanked = false

  if (link) {
    unreleased = link.identifier === 'unreleased'
    yanked = link.identifier === 'yanked'

    identifier = link.identifier ?? ''
    version = link.label ?? ''

    const definition = definitions.find(
      (def) => def.identifier === link.identifier
    )
    if (definition && usedDefinitionIds && link.identifier) {
      usedDefinitionIds.add(link.identifier.toLowerCase())
    }
    url = definition ? (definition.url ?? null) : null

    date = text?.value?.trim().replace('- ', '').trim() ?? null
  } else if (text?.value) {
    const match = text.value.match(/\[(.*?)\]/)

    if (match) {
      const [, tag] = match
      if (tag === 'Unreleased') {
        identifier = 'unreleased'
        version = tag
        unreleased = true
      } else if (tag === 'YANKED') {
        const [first, rest] = text.value.trim().split(' - ')
        const [second] = rest?.split(' ') ?? []
        identifier = first ?? ''
        version = identifier
        date = second ?? null
        yanked = true
      }
    } else {
      const parts = text.value.trim().split(' - ')
      version = parts[0] ?? ''
      date = parts[1] ?? null
      identifier = version
    }
  }

  return {
    identifier,
    version,
    url,
    date,
    unreleased,
    yanked,
  }
}

function parseAction(action: MdastNode): Node {
  const changes = action.changes as MdastNode | undefined
  const children = action.children ?? []
  const name = (children[0] as MdastNode)?.value ?? ''

  return createAction(
    { name: name as never },
    changes ? parseChanges(changes.children ?? []) : []
  )
}

function parseChanges(changes: MdastNode[]): Node[] {
  return changes.map((change) => {
    const groupList = select(':root > list', change) as MdastNode | null
    if (groupList) {
      const nameNode = select(
        ':first-child > text',
        change
      ) as MdastNode | null
      return createGroup(
        { name: nameNode?.value ?? '' },
        groupList.children?.map((c) =>
          createChange((c as MdastNode).children ?? [])
        ) ?? []
      )
    }
    return createChange(change.children ?? [])
  })
}

/**
 * root {
 *   preface {}
 *   release [version, date, link?] {
 *     action [name=(ADDED, CHANGED, REMOVED)] {
 *        group {
 *          change {
 *
 *          }
 *        }
 *        change {
 *
 *        }
 *     }
 *   }
 * }
 **/
