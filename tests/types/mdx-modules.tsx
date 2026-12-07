import type { JSX } from '@solidjs/web'

import type { MDXComponents, MdxHeading, MdxWrapperProps } from '../../src/mdx'

import Doc, {
  frontmatter as docFrontmatter,
  headings as docHeadings,
  route as docRoute,
} from './fixtures/doc.md'
import Post, { frontmatter, headings, route } from './fixtures/post.mdx'
import type { MDXContentProps } from './fixtures/post.mdx'

declare const overrides: Record<string, unknown>

// Exported `MDXComponents` maps are accepted by compiled MDX/Markdown modules.
const components = overrides as MDXComponents
const post = <Post components={components} />
const doc = <Doc components={{ h1: (props) => <h1 class="title" {...props} /> }} />

// `MdxWrapperProps` and `MDXComponents['wrapper']` support typed frontmatter.
interface GuideFrontmatter extends Record<string, unknown> {
  title: string
}
const typedWrapper = (props: MdxWrapperProps<GuideFrontmatter>): JSX.Element => (
  <article data-path={props.routePath} data-title={props.frontmatter.title}>
    {props.children}
  </article>
)
const wrapperComponents: MDXComponents = { wrapper: typedWrapper }
const wrappedPost = <Post components={wrapperComponents} />

// `headings` is typed as `ReadonlyArray<MdxHeading>`.
const firstHeading: MdxHeading | undefined = headings[0]
const docFirstHeading: MdxHeading | undefined = docHeadings[0]

// `route` is typed as the MDX route config, not an opaque record.
const draft: boolean | undefined = route.draft
const docDraft: boolean | undefined = docRoute.draft
const title: string | undefined = route.metadata?.title
const props: MDXContentProps = { components }

// @ts-expect-error draft is a boolean, not a string.
const invalidDraft: string = route.draft
// @ts-expect-error component overrides must be components, not strings.
const invalidPost = <Post components={{ h1: 'h2' }} />
// @ts-expect-error wrapper override must be a component, not a string.
const invalidWrapper: MDXComponents = { wrapper: 'article' }
// @ts-expect-error frontmatter values are unknown until narrowed.
const unsafeTitle: string = frontmatter.title
// @ts-expect-error headings array is readonly.
headings.push({ depth: 1, text: 'x', slug: 'x' })

void post
void doc
void wrappedPost
void firstHeading
void docFirstHeading
void draft
void docDraft
void title
void props
void docFrontmatter
void invalidDraft
void invalidPost
void invalidWrapper
void unsafeTitle
