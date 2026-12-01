// Authentication routes: signup, login, and current user profile (/api/auth/me).

import { sendJson } from '../http/app.js';
import { requireUser } from '../http/guards.js';

export function registerAuthRoutes(router, { authService }) {
  router.post('/api/auth/signup', async (req, res) => {
    const result = await authService.signup(req.body);
    sendJson(res, 201, result);
  });

  router.post('/api/auth/login', async (req, res) => {
    const result = await authService.login(req.body);
    sendJson(res, 200, result);
  });

  router.get('/api/auth/me', async (req, res) => {
    const user = await requireUser(req, authService);
    sendJson(res, 200, { user });
  });
}
