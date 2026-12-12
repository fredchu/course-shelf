export function isBgIgnored(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[data-bg-ignore]')
}
