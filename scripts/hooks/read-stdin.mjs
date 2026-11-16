// Shared helper for Kiro hook scripts: read the event JSON from STDIN.
//
// Kiro writes the event and closes STDIN. If nothing arrives (interactive
// terminal, or a host that never closes the pipe) we give up after `timeoutMs`
// instead of hanging the session.

/**
 * @param {number} [timeoutMs]
 * @returns {Promise<string>} raw STDIN text (possibly empty)
 */
export function readStdin(timeoutMs = 5000) {
  return new Promise((resolve) => {
    const chunks = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      process.stdin.removeAllListeners();
      process.stdin.pause();
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const timer = setTimeout(finish, timeoutMs);
    if (process.stdin.isTTY) {
      finish();
      return;
    }
    process.stdin.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

/**
 * Parse STDIN as a JSON object. Returns null when it is empty, malformed,
 * or not an object.
 * @param {string} raw
 * @returns {Record<string, unknown> | null}
 */
export function parseEvent(raw) {
  try {
    const value = JSON.parse(raw.replace(/^\uFEFF/, ''));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
