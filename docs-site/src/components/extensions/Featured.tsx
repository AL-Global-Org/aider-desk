import Link from '@docusaurus/Link';
import { Source, type Listing } from './catalog';
import { ExtensionIcon } from './ExtensionIcon';
import styles from './marketplace.module.css';

const picks = [
  { id: 'agent-browser', caption: 'Automate a browser' },
  { id: 'programmatic-tool-calls', caption: 'Chain tools with code' },
  { id: 'destructive-command-guard', caption: 'Block dangerous commands' },
];

type Props = { listings: Listing[] };
export const Featured = ({ listings }: Props) => (
  <section className={styles.featured} aria-label="Featured extensions">
    {picks.map(({ id, caption }) => {
      const item = listings.find((entry) => entry.source === Source.Official && entry.id === id);
      return (
        item && (
          <Link key={id} to={item.path} className={styles.identity}>
            <ExtensionIcon item={item} />
            <div>
              <small>{caption}</small>
              <strong>{item.name} →</strong>
            </div>
          </Link>
        )
      );
    })}
  </section>
);
