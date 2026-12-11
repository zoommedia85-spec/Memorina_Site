// Memorina: serve every request over HTTPS, then hand it to the static assets,
// with the admin page gated by src/admin-gate.js.
import { adminGate } from './admin-gate.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.protocol === 'http:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }

    const gated = await adminGate(request, env);
    if (gated) return gated;

    return env.ASSETS.fetch(request);
  }
};
