import * as vscode from 'vscode';
import type { ThemeSetting } from './web/playPage';

export { themeColors } from './web/playPage';
export type { ThemeColors } from './web/playPage';

export function themeSetting(): ThemeSetting {
    const s = vscode.workspace.getConfiguration('Beguilex').get<string>('interpreterTheme') ?? 'auto';
    return s === 'light' || s === 'dark' ? s : 'auto';
}

export function resolveIsLight(): boolean {
    const s = themeSetting();
    return s === 'light' || (s === 'auto' && vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light);
}
