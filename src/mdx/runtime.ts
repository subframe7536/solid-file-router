import type { JSX } from '@solidjs/web'
import { dynamic } from '@solidjs/web'
import { createComponent, createContext, useContext } from 'solid-js'
import type { Component, ParentProps } from 'solid-js'

/** A component that can override an MDX element or component. */
export type MDXComponent<Props = Record<string, unknown>> = (props: Props) => JSX.Element
/** Component overrides supplied to `MDXProvider` or `useMDXComponents`. */
export type MDXComponents = {
  [Name in keyof JSX.IntrinsicElements]?: MDXComponent<JSX.IntrinsicElements[Name]>
} & {
  [name: string]: MDXComponent<never> | undefined
  wrapper?: MDXComponent<ParentProps>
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

const EMPTY_COMPONENTS: MDXComponents = {}
const MDX_CONTEXT_ID = Symbol.for('solid-file-router.mdxContext')
const MDXContext = createContext<MDXComponents>(EMPTY_COMPONENTS)
Object.assign(MDXContext, { id: MDX_CONTEXT_ID })

/** Provides runtime component overrides to descendants rendered from MDX. */
export function MDXProvider(props: ParentProps<{ components?: MDXComponents }>): JSX.Element {
  const parentComponents = useContext(MDXContext)

  return createComponent(MDXContext, {
    get value() {
      return { ...parentComponents, ...props.components }
    },
    get children() {
      return props.children
    },
  })
}

/**
 * Resolves runtime and locally supplied MDX component overrides.
 * @default `{}` for `localComponents`.
 */
export function useMDXComponents(localComponents: MDXComponents = {}): MDXComponents {
  return { ...useContext(MDXContext), ...localComponents }
}

/**
 * Converts any string tag entries in an MDX `_components` map into cached
 * `dynamic()` components so JSX member expressions (`<_components.a>`) work
 * in Solid 2 even when an overridden tag has no provider/prop implementation.
 */
export function resolveMdxComponents(
  components: Record<string, unknown>,
): Record<string, unknown> {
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
