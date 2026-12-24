import Script, { type ScriptProps } from 'next/script';
import { isManagedTrackingScript, parseAdminScripts } from '@/lib/adminScripts';

export default function AdminScripts({ id, snippet, strategy = 'afterInteractive' }: {
  id: string;
  snippet: string;
  strategy?: Extract<ScriptProps['strategy'], 'afterInteractive' | 'lazyOnload'>;
}) {
  const scripts = parseAdminScripts(snippet).filter((script) => !isManagedTrackingScript(script));
  return <>{scripts.map(({ code, ...attributes }, index) => (
    <Script
      key={`${id}-${index}`}
      {...attributes}
      id={attributes.id || (scripts.length === 1 ? id : `${id}-${index}`)}
      strategy={strategy}
      dangerouslySetInnerHTML={attributes.src ? undefined : { __html: code || '' }}
    />
  ))}</>;
}
