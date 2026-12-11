import type { NavCounts } from '../../lib/data/selectors';
import {
  Bell,
  CalendarDays,
  CircleHelp,
  FileCheck2,
  Focus,
  Gift,
  Keyboard,
  Library,
  ListChecks,
  Repeat,
  Settings,
  Trophy,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

/**
 * Contadores da navegação: os dos estudos e o distintivo único das notificações não lidas (ele
 * substitui o de Amigos; a contagem de pedidos continua dentro da página Amigos).
 */
export type ShellCounts = NavCounts & { notificacoes: number };
export type CounterKey = keyof ShellCounts;

/** Texto lido pelo leitor de tela no distintivo (só onde o número sozinho não basta). */
export function counterLabel(key: CounterKey, count: number): string | undefined {
  if (key !== 'notificacoes') return undefined;
  return count === 1 ? '1 notificação não lida' : `${count} notificações não lidas`;
}

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Contador rosa, resolvido em runtime a partir dos mocks. */
  counter?: CounterKey;
  badgeNew?: boolean;
}

export const MENU_ITEMS: readonly NavItem[] = [
  { to: '/calendario', label: 'Calendário', icon: CalendarDays },
  { to: '/provas', label: 'Provas', icon: FileCheck2, counter: 'provas' },
  { to: '/tarefas', label: 'Tarefas', icon: ListChecks, counter: 'tarefas' },
  { to: '/materias', label: 'Matérias', icon: Library },
  { to: '/habitos', label: 'Hábitos', icon: Repeat, counter: 'habitos' },
  { to: '/foco', label: 'Modo Foco', icon: Focus, badgeNew: true },
  { to: '/perfil', label: 'Perfil', icon: UserRound },
  { to: '/amigos', label: 'Amigos', icon: UsersRound },
  { to: '/desafios', label: 'Desafios', icon: Trophy },
  { to: '/notificacoes', label: 'Notificações', icon: Bell, counter: 'notificacoes' },
];

export const SETTINGS_ITEMS: readonly NavItem[] = [
  { to: '/convidar', label: 'Convidar amigos', icon: Gift },
  { to: '/faq', label: 'FAQ', icon: CircleHelp },
  { to: '/atalhos', label: 'Atalhos', icon: Keyboard },
  { to: '/preferencias', label: 'Preferências', icon: Settings },
];
