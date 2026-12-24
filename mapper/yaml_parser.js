/**
 * Minimal, zero-dependency YAML parser for flat & 1-level nested key: value configs.
 */
function parseSimpleYaml(text) {
  const result = {};
  let currentSection = null;

  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.replace(/#.*$/, '');
    if (!line.trim()) continue;

    const indent = line.search(/\S/);
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    const val = line.slice(colonIdx + 1).trim().replace(/^["']|["']$/g, '');

    if (indent === 0) {
      if (val === '') {
        result[key] = {};
        currentSection = result[key];
      } else {
        result[key] = val;
        currentSection = null;
      }
    } else if (currentSection) {
      currentSection[key] = val;
    }
  }
  return result;
}

module.exports = { parseSimpleYaml };
