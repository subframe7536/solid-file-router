import type { MDXComponents } from '../../src/mdx'

import Doc, { frontmatter as docFrontmatter, route as docRoute } from './fixtures/doc.md'
import Post, { frontmatter, route } from './fixtures/post.mdx'
import type { MDXContentProps } from './fixtures/post.mdx'

declare const overrides: Record<string, unknown>

// Exported `MDXComponents` maps are accepted by compiled MDX/Markdown modules.
const components = overrides as MDXComponents
const post = <Post components={components} />
const doc = <Doc components={{ h1: (props) => <h1 class="title" {...props} /> }} />

// `route` is typed as the MDX route config, not an opaque record.
const draft: boolean | undefined = route.draft
const docDraft: boolean | undefined = docRoute.draft
const title: string | undefined = route.metadata?.title
const props: MDXContentProps = { components }

// @ts-expect-error draft is a boolean, not a string.
const invalidDraft: string = route.draft
// @ts-expect-error component overrides must be components, not strings.
const invalidPost = <Post components={{ h1: 'h2' }} />
// @ts-expect-error frontmatter values are unknown until narrowed.
const unsafeTitle: string = frontmatter.title

void post
void doc
void draft
void docDraft
void title
void props
void docFrontmatter
void invalidDraft
void invalidPost
void unsafeTitle
