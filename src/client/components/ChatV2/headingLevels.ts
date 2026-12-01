import type { Nodes, Root } from 'mdast'

/** The shallowest heading depth in the markdown, or undefined when it has no headings */
export const minHeadingDepth = (node: Nodes): number | undefined => {
  const own = node.type === 'heading' ? node.depth : undefined
  if (!('children' in node)) return own
  return (node.children as Nodes[]).reduce<number | undefined>((min, child) => {
    const depth = minHeadingDepth(child)
    return depth === undefined || (min !== undefined && min <= depth) ? min : depth
  }, own)
}

/**
 * The level of a markdown heading inside a message whose own heading is at `messageLevel`: the shallowest heading
 * of the message is one level below the message heading and the others keep their depth relative to it, up to
 * level 6. So whether an answer starts its headings at `#` or `###`, they nest under the message without skipping
 * levels. The chat (messages at level 3) and the exports (messages at level 2) use the same rule.
 */
export const contentHeadingLevel = (depth: number, minDepth: number, messageLevel: number) => Math.min(Math.max(messageLevel + 1 + depth - minDepth, 1), 6)

/**
 * Sets the depth of every heading in the markdown to its level under a message heading at `messageLevel`.
 * `onHeading` gets each heading with the depth it was written with, before it is changed.
 */
export const nestHeadings = (root: Root, messageLevel: number, onHeading?: (node: Extract<Nodes, { type: 'heading' }>, writtenDepth: number) => void): Root => {
  const minDepth = minHeadingDepth(root)
  if (minDepth === undefined) return root
  const visit = (node: Nodes) => {
    if (node.type === 'heading') {
      onHeading?.(node, node.depth)
      node.depth = contentHeadingLevel(node.depth, minDepth, messageLevel) as typeof node.depth
    }
    if ('children' in node) (node.children as Nodes[]).forEach(visit)
  }
  visit(root)
  return root
}

/** Class of a heading in a chat answer, by the depth it was written with, so that it keeps its look at its new level */
export const writtenHeadingClass = (depth: number) => `md-h${depth}`

/**
 * Remark plugin for chat answers: headings nest under the message heading at `messageLevel` (see
 * `contentHeadingLevel`) and get `writtenHeadingClass` of their written depth.
 */
export const remarkNestHeadings = (messageLevel: number) => (tree: Root) => {
  nestHeadings(tree, messageLevel, (node, writtenDepth) => {
    const hProperties = node.data?.hProperties ?? {}
    node.data = { ...node.data, hProperties: { ...hProperties, className: writtenHeadingClass(writtenDepth) } }
  })
}

/** Browser default sizes and margins of h1–h6, keyed by `writtenHeadingClass`, so a nested heading looks as written */
export const writtenHeadingSx = Object.fromEntries(
  [
    [2, 0.67],
    [1.5, 0.83],
    [1.17, 1],
    [1, 1.33],
    [0.83, 1.67],
    [0.67, 2.33],
  ].map(([fontSize, margin], i) => [`& .${writtenHeadingClass(i + 1)}`, { fontSize: `${fontSize}em`, marginBlock: `${margin}em`, fontWeight: 'bold' }]),
)
