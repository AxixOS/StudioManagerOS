/**
 * Stripe's v1 API takes form-encoded bodies with brackets for nesting:
 * `line_items[0][price_data][currency]=eur`. This reads them into objects and
 * arrays, which is all the stand-in needs.
 */
type Tree = { [key: string]: Tree | string };

export function readForm(body: string): Record<string, unknown> {
  const root: Tree = {};
  for (const [name, value] of new URLSearchParams(body)) {
    const keys = name.replace(/\]/g, '').split('[');
    let node: Tree = root;
    keys.forEach((key, index) => {
      if (index === keys.length - 1) {
        node[key] = value;
        return;
      }
      const next = node[key];
      if (typeof next === 'object') {
        node = next;
      } else {
        const created: Tree = {};
        node[key] = created;
        node = created;
      }
    });
  }
  return arrays(root) as Record<string, unknown>;
}

/** An object whose keys are 0, 1, 2… is an array. */
function arrays(node: Tree | string): unknown {
  if (typeof node === 'string') return node;
  const keys = Object.keys(node);
  const converted = Object.fromEntries(keys.map((key) => [key, arrays(node[key] ?? '')]));
  if (keys.length > 0 && keys.every((key, index) => key === String(index))) {
    return keys.map((key) => converted[key]);
  }
  return converted;
}
