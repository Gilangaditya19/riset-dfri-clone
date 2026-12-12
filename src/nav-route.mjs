export function isNavRoute(path, href) {
  return path === href || path.startsWith(href + '/')
}

export function activeNavIndex(path, items) {
  return items.findIndex(({ href, routes = [] }) => href ? isNavRoute(path, href) : routes.some(route => isNavRoute(path, route)))
}
