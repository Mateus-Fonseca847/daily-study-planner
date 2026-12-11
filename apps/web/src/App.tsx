import type { ReactNode } from 'react';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { MENU_ITEMS, SETTINGS_ITEMS } from './components/layout/nav';
import { CalendarPage } from './features/calendar/CalendarPage';
import { ChallengesPage } from './features/challenges/ChallengesPage';
import { FriendsPage } from './features/friends/FriendsPage';
import { HabitsPage } from './features/habits/HabitsPage';
import { NotificationsPage } from './features/notifications/NotificationsPage';
import { FocusPage } from './features/focus/FocusPage';
import { ProfilePage } from './features/profile/ProfilePage';
import { PreferencesPage } from './features/preferences/PreferencesPage';
import { TasksPage } from './features/tasks/TasksPage';
import { EntryRedirect } from './pages/EntryRedirect';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { TermsPage } from './pages/TermsPage';
import { setPushNavigator } from './lib/push/open-target';
import { CALENDAR_PATH, LEGACY_REDIRECTS } from './lib/routes/legacy';

/** Páginas reais; as demais rotas do menu mostram o placeholder. */
const PAGES: Record<string, ReactNode> = {
  [CALENDAR_PATH]: <CalendarPage />,
  '/tarefas': <TasksPage />,
  '/habitos': <HabitsPage />,
  '/foco': <FocusPage />,
  '/perfil': <ProfilePage />,
  '/amigos': <FriendsPage />,
  '/desafios': <ChallengesPage />,
  '/notificacoes': <NotificationsPage />,
  '/preferencias': <PreferencesPage />,
};

const routes: RouteObject[] = [
  // Fora do shell: sem barra lateral nem topo.
  { path: '/entrar', element: <LoginPage /> },
  { path: '/privacidade', element: <PrivacyPage /> },
  { path: '/termos', element: <TermsPage /> },
  {
    // Roteador de dados: necessário para o bloqueador de navegação do Modo Foco (`useBlocker`).
    element: <AppShell />,
    children: [
      { index: true, element: <EntryRedirect /> },
      ...[...MENU_ITEMS, ...SETTINGS_ITEMS].map((item) => ({
        path: item.to,
        element: PAGES[item.to] ?? <PlaceholderPage item={item} />,
      })),
      // Rotas aposentadas (Blocos, Estatísticas, Provas, Matérias) levam ao destino atual.
      ...Object.entries(LEGACY_REDIRECTS).map(([path, to]) => ({
        path,
        element: <Navigate to={to} replace />,
      })),
      { path: '*', element: <Navigate to={CALENDAR_PATH} replace /> },
    ],
  },
];

const router = createBrowserRouter(routes);
// O clique numa notificação navega pelo roteador (o bloqueio do Modo Foco continua valendo).
setPushNavigator((url) => void router.navigate(url));

export function App() {
  return <RouterProvider router={router} />;
}
