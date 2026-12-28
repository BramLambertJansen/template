// One base template for every mail: plain text and HTML with the same content, sender (app name) and
// footer. All text is escaped (a name is input from a user); an action link must be http(s).
// HTML with inline styles and a table as the button: mail clients ignore <style> and modern CSS.

import { DEFAULT_UI_LANGUAGE } from '../../shared/language.ts';
import { mailTexts, type CoreMailLanguage } from './texts.ts';

type MailLayoutLanguage = {
  readonly locale: CoreMailLanguage['locale'];
  readonly texts: Pick<CoreMailLanguage['texts'], 'linkFallback'>;
};

export interface MailContent {
  readonly appName: string;
  readonly greeting: string;
  readonly paragraphs: readonly string[];
  // The button; in the text version the link is on its own line, so a mail client makes it clickable.
  // labelInText: the button label in the text version too, before the link (confirmations: "Wijziging bevestigen:").
  readonly action?: { readonly label: string; readonly url: string; readonly labelInText?: boolean };
  // After the button, e.g. how long the link works.
  readonly closing?: readonly string[];
}

export interface RenderedMail {
  readonly text: string;
  readonly html: string;
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

// Only absolute http(s) links; the normalized form (no spaces or line breaks) goes into the mail.
function safeUrl(url: string): string {
  if (!URL.canParse(url)) throw new Error('mail: only absolute http(s) links');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`mail: only http(s) links, not ${parsed.protocol}`);
  }
  return parsed.href;
}

// A line break in input (e.g. a name) would become its own line in the text version, even a fake link.
function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ');
}

// Single quotes: the style itself is between double quotes in the attribute.
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;";
const P = `margin:0 0 16px;font-size:15px;line-height:1.5;color:#1f2933;${FONT}`;
const SMALL = `margin:0 0 16px;font-size:13px;line-height:1.5;color:#52606d;${FONT}`;
const FOOTER = `margin:24px 0 0;font-size:13px;line-height:1.5;color:#52606d;${FONT}`;

function paragraph(text: string): string {
  return `<p style="${P}">${escapeHtml(oneLine(text))}</p>`;
}

function button(label: string, url: string, linkFallback: string): string {
  const href = escapeHtml(url);
  return [
    // Padding on the cell, not on the link: Outlook ignores padding on an inline element.
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr>',
    '<td style="border-radius:6px;background:#1f2933;padding:12px 20px;">',
    `<a href="${href}" style="font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;${FONT}">`,
    `${escapeHtml(label)}</a></td></tr></table>`,
    `<p style="${SMALL}">${escapeHtml(linkFallback)}<br>`,
    `<a href="${href}" style="color:#1f2933;word-break:break-all;">${href}</a></p>`,
  ].join('');
}

function actionText(label: string, url: string, options: { readonly labelInText?: boolean }): string[] {
  return options.labelInText === true ? [`${oneLine(label)}:`, url, ''] : [url, ''];
}

function renderText(content: MailContent, url: string | undefined): string {
  return [
    oneLine(content.greeting),
    '',
    ...content.paragraphs.flatMap((text) => [oneLine(text), '']),
    ...(content.action === undefined || url === undefined ? [] : actionText(content.action.label, url, content.action)),
    ...(content.closing ?? []).flatMap((text) => [oneLine(text), '']),
    '-- ',
    content.appName,
  ].join('\n');
}

function renderHtml(content: MailContent, url: string | undefined, language?: MailLayoutLanguage): string {
  const locale = language?.locale ?? DEFAULT_UI_LANGUAGE;
  const linkFallback = language?.texts.linkFallback ?? mailTexts.linkFallback;
  const body = [
    paragraph(content.greeting),
    ...content.paragraphs.map(paragraph),
    ...(content.action === undefined || url === undefined ? [] : [button(content.action.label, url, linkFallback)]),
    ...(content.closing ?? []).map(paragraph),
  ].join('');
  const footer = `<p style="${FOOTER}">${escapeHtml(content.appName)}</p>`;
  return [
    `<!doctype html><html lang="${escapeHtml(locale)}"><head><meta charset="utf-8">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escapeHtml(content.appName)}</title></head>`,
    '<body style="margin:0;padding:24px;background:#f5f7fa;">',
    // A table with a fixed width instead of max-width on a div: Outlook ignores max-width.
    '<table role="presentation" width="560" cellpadding="0" cellspacing="0" align="center" ',
    'style="width:100%;max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;"><tr><td style="padding:32px;">',
    body,
    footer,
    '</td></tr></table></body></html>',
  ].join('');
}

export function renderMail(content: MailContent, language?: MailLayoutLanguage): RenderedMail {
  const url = content.action === undefined ? undefined : safeUrl(content.action.url);
  return { text: renderText(content, url), html: renderHtml(content, url, language) };
}
