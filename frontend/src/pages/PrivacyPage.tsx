import type { ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import policy from '../legal/privacy-policy.md?raw'

/** The text of a React node, for building an id from a heading. */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && 'props' in node) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

/**
 * The id of a heading: lower case, punctuation dropped, spaces as hyphens. It matches the policy's own
 * anchors, such as #erasing-your-health-data, so in-page links scroll to the heading.
 */
export function headingId(children: ReactNode): string {
  return textOf(children)
    .toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .trim()
    .replace(/ /g, '-')
}

const components: Components = {
  h1: ({ node: _node, children, ...rest }) => (
    <h1 id={headingId(children)} {...rest}>
      {children}
    </h1>
  ),
  h2: ({ node: _node, children, ...rest }) => (
    <h2 id={headingId(children)} {...rest}>
      {children}
    </h2>
  ),
  h3: ({ node: _node, children, ...rest }) => (
    <h3 id={headingId(children)} {...rest}>
      {children}
    </h3>
  ),
}

/**
 * The health privacy policy, served at /privacy without sign-in (the Play listing and the Health Connect
 * rationale link here). The text is read from frontend/src/legal/privacy-policy.md, the only copy. Markdown
 * is rendered with react-markdown, which escapes raw HTML in the source.
 */
export default function PrivacyPage() {
  return (
    <main className="mobile-page legal-page">
      <article className="privacy-policy">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {policy}
        </ReactMarkdown>
      </article>
    </main>
  )
}
