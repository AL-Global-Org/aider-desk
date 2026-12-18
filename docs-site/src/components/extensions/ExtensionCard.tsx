import Link from '@docusaurus/Link';
import { capabilityName, type Listing } from './catalog';
import { ExtensionIcon } from './ExtensionIcon';
import styles from './marketplace.module.css';

type Props = { item: Listing };
export const ExtensionCard = ({ item }: Props) => (
  <Link className={styles.card} to={item.path}>
    <div className={styles.identity}>
      <ExtensionIcon item={item} />
      <div>
        <h3>{item.name}</h3>
        <small>
          v{item.version}
          {item.author && ` · ${item.author}`}
        </small>
      </div>
    </div>
    <p>{item.description}</p>
    <div className={styles.tags}>
      {item.capabilities.slice(0, 3).map((cap) => (
        <span key={cap}>{capabilityName(cap)}</span>
      ))}
      {item.capabilities.length > 3 && <span>+{item.capabilities.length - 3}</span>}
    </div>
    <div className={styles.foot}>
      <span className={styles[item.source]}>{item.source}</span>
      {item.installs !== undefined && (
        <span>
          {item.installs.toLocaleString('en-US')} {item.installs === 1 ? 'install' : 'installs'}
        </span>
      )}
      <span aria-hidden="true">↗</span>
    </div>
  </Link>
);
