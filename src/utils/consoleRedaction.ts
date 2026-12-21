/*
 * Applica il mascheramento delle credenziali a tutto l'output della console.
 * Va importato per primo nel punto d'ingresso: da quel momento ogni
 * console.log/info/debug/warn/error passa da redactLogText, compresi i log
 * aggiunti in futuro dall'upstream.
 *
 * Il messaggio viene composto con util.formatWithOptions, come fa la console
 * di Node, quindi l'aspetto dei log non cambia.
 */
import { formatWithOptions } from 'util';
import { redactLogText } from './logRedaction';

const METHODS = ['log', 'info', 'debug', 'warn', 'error'] as const;
const INSTALLED = Symbol.for('streamvix.consoleRedaction');

export function installConsoleRedaction(): void {
    const target = console as unknown as Record<string | symbol, unknown>;
    if (target[INSTALLED] || process.env.STREAMVIX_LOG_REDACTION === '0') return;
    target[INSTALLED] = true;

    for (const method of METHODS) {
        const original = console[method].bind(console) as (...args: unknown[]) => void;
        (console as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
            let line: string;
            try {
                line = redactLogText(formatWithOptions({ colors: false }, ...args));
            } catch {
                line = '[log non stampabile]';
            }
            original(line);
        };
    }
}

installConsoleRedaction();
