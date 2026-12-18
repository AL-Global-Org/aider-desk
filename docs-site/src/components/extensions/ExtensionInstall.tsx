import { useState } from 'react';
import Link from '@docusaurus/Link';
import { Source, type Extension } from './catalog';
import styles from './marketplace.module.css';

type Props = { extension: Extension };
export const ExtensionInstall = ({ extension }: Props) => {
  const [global, setGlobal] = useState(false);
  const [status, setStatus] = useState('Copy');
  const command = `npx @aiderdesk/extensions install ${extension.installTarget}${global ? ' --global' : ''}`;
  const toggleScope = () => {
    setGlobal(!global);
    setStatus('Copy');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setStatus('Copied!');
    } catch {
      setStatus('Select and copy manually');
    }
  };
  return (
    <section className={styles.install}>
      <h2>Installation</h2>
      <p>
        In AiderDesk, open <strong>Settings → Extensions → Available</strong> and search for <strong>{extension.name}</strong>.
      </p>
      {extension.source === Source.Community && (
        <p>
          <strong>Community code runs with your permissions.</strong> Review the source and dependencies before installing.
        </p>
      )}
      <p>
        Or use the <Link to="/docs/extensions/installation">CLI</Link>:
      </p>
      <label>
        <input type="checkbox" checked={global} onChange={toggleScope} /> Install globally for all projects
      </label>
      <div className={styles.command}>
        <code>{command}</code>
        <button type="button" onClick={copy} aria-live="polite">
          {status}
        </button>
      </div>
    </section>
  );
};
