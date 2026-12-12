import { expect, test } from 'vitest'
import { href, parse } from './router'

test('parse and href handle /notes', () => {
  expect(parse('/notes')).toEqual({ page: 'notes' })
  expect(href.notes()).toBe('/notes')
})

test('parse and href handle existing routes', () => {
  expect(parse('/')).toEqual({ page: 'home' })
  expect(parse('/favs')).toEqual({ page: 'favs' })
  expect(parse('/saved')).toEqual({ page: 'saved' })
  expect(parse('/c/course%201')).toEqual({ page: 'course', cid: 'course 1' })
  expect(parse('/v/vid-1')).toEqual({ page: 'watch', vid: 'vid-1' })
  expect(href.home()).toBe('/')
  expect(href.favs()).toBe('/favs')
  expect(href.saved()).toBe('/saved')
  expect(href.course('course 1')).toBe('/c/course%201')
  expect(href.watch('vid-1')).toBe('/v/vid-1')
})
