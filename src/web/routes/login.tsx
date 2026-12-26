import { createFileRoute } from '@tanstack/react-router';
import { LoginPage } from '#core/web/account/login/login-page.tsx';
import { accountRoutes } from '#web/lib/account.ts';

// Public (framework §3): the login screen of the account module (ADR 0124).
export const Route = createFileRoute('/login')({ ...accountRoutes.login, component: LoginPage });
