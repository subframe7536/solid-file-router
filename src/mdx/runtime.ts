import type { JSX } from '@solidjs/web'
import { dynamic } from '@solidjs/web'
import { createComponent } from 'solid-js'
import type { Component } from 'solid-js'

import type { MdxHeading } from './router'

/** A component that can override an MDX element or component. */
export type MDXComponent<Props = Record<string, unknown>> = (props: Props) => JSX.Element

/** Props accepted by a compiled MDX/Markdown default export. */
export interface MDXContentProps {
  /** Per-render component overrides, merged over the `mdx-components` module. */
  components?: MDXComponents
}

/** Props passed to `MDXComponents['wrapper']` (MDX layout component). */
export interface MdxWrapperProps<
  TFrontmatter extends Record<string, unknown> = Record<string, unknown>,
> extends MDXContentProps {
  frontmatter: TFrontmatter
  headings: ReadonlyArray<MdxHeading>
  routePath?: string
  path?: string
  children?: JSX.Element
}

/** Component overrides supplied by an `mdx-components` module or `props.components`. */
export type MDXComponents = {
  [Name in keyof JSX.IntrinsicElements]?: MDXComponent<JSX.IntrinsicElements[Name]>
} & {
  [name: string]: MDXComponent<never> | undefined
  // oxlint-disable-next-line typescript/no-explicit-any -- contravariant wrapper props allow typed frontmatter
  wrapper?: MDXComponent<MdxWrapperProps<any>>
}

const tagComponents = new Map<string, Component<Record<string, unknown>>>()

function getTagComponent(tag: string): Component<Record<string, unknown>> {
  let comp = tagComponents.get(tag)
  if (!comp) {
    comp = dynamic(() => tag as keyof JSX.IntrinsicElements) as Component<Record<string, unknown>>
    tagComponents.set(tag, comp)
  }
  return comp
}

/**
 * Converts any string tag entries in an MDX `_components` map into cached
 * `dynamic()` components so JSX member expressions (`<_components.a>`) work
 * in Solid 2 even when an overridden tag has no static/prop implementation.
 */
export function resolveMdxComponents(components: Record<string, unknown>): Record<string, unknown> {
  for (const [key, value] of Object.entries(components)) {
    if (typeof value === 'string') {
      components[key] = getTagComponent(value)
    }
  }
  return components
}

/**
 * Automatic JSX runtime used by compiled MDX output. Invokes function components
 * directly with `createComponent` so `component` props and reactive getters are
 * preserved; routes non-function elements (such as intrinsic tag strings) through
 * `dynamic()` so they work on both server and client in Solid 2.
 */
export function jsx(type: unknown, props: Record<string, unknown>): JSX.Element {
  if (typeof type === 'function') {
    return createComponent(type as Component<Record<string, unknown>>, props)
  }
  if (typeof type === 'string') {
    return createComponent(getTagComponent(type), props)
  }
  return createComponent(
    dynamic(() => type as keyof JSX.IntrinsicElements) as Component<Record<string, unknown>>,
    props,
  )
}
export const jsxs = jsx
export const jsxDEV = jsx

export function Fragment(props: { children?: JSX.Element }): JSX.Element {
  return props.children
}
