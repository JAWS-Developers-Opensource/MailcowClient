// Security guard rails that oxlint has no built-in rule for, enforced by tests/lint-policy.test.ts.
// If one blocks a change, discuss it in review instead of disabling it.
const forbidden = [
  ["JSXAttribute[name.name='dangerouslySetInnerHTML']", 'Render text, or sanitized mail in the sandboxed reader frame.'],
  ['AssignmentExpression[left.property.name=/^(inner|outer)HTML$/]', 'Only sanitized HTML may reach the DOM; see formattedHtml().'],
  ["CallExpression[callee.property.name='insertAdjacentHTML']", 'Only sanitized HTML may reach the DOM; see formattedHtml().'],
  ["Property[key.name='rejectUnauthorized'][value.value!=true]", 'TLS certificates must always be verified.'],
  ['Property[key.name=/^(nodeIntegration|webviewTag|allowRunningInsecureContent)$/][value.value!=false]', 'Keep the renderer isolated from Node.js.'],
  ['Property[key.name=/^(contextIsolation|sandbox|webSecurity)$/][value.value!=true]', 'Keep the renderer isolated from Node.js.'],
  ["MemberExpression[object.name='Math'][property.name='random']", 'Use crypto.randomUUID() for identifiers.'],
]

export default {
  meta: { name: 'security' },
  rules: {
    'no-unsafe-syntax': {
      create: context => Object.fromEntries(
        forbidden.map(([selector, message]) => [selector, node => context.report({ node, message })]),
      ),
    },
  },
}
