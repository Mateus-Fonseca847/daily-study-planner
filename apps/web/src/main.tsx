import './lib/zod-config'; // antes de qualquer schema ser criado
import '@fontsource-variable/inter';
import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startAchievements } from './lib/achievements/start';
import { startAuth } from './lib/auth/auth-store';
import { startChallenges } from './lib/challenges/challenges-store';
import { useData } from './lib/data/app-store';
import { startInbox } from './lib/notifications/inbox-store';
import { setupPwa } from './lib/pwa/register';
import { startReminders } from './lib/reminders/publisher';
import { installVisualViewport } from './lib/responsive/visual-viewport';
import { startFriends } from './lib/social/friends-store';
import { startSocial } from './lib/social/social-store';
import { startSync } from './lib/sync/runtime';
import { startTheme } from './lib/theme/theme-store';

startTheme();
setupPwa();
installVisualViewport();
startAuth();
startSync();
startAchievements();
startSocial();
startFriends();
startInbox(useData);
startChallenges(useData);
startReminders();

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
