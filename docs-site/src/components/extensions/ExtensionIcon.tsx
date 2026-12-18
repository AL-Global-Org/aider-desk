import { useState } from 'react';
import type { Listing } from './catalog';
import styles from './marketplace.module.css';

type Props = { item: Listing };
export const ExtensionIcon = ({ item }: Props) => {
  const [failed, setFailed] = useState(false);
  const handleError = () => setFailed(true);
  return (
    <span className={styles.icon} aria-hidden="true">
      {item.iconUrl && !failed ? (
        <img src={item.iconUrl} alt="" loading="lazy" onError={handleError} />
      ) : (
        item.name.slice(0, 2).toUpperCase()
      )}
    </span>
  );
};
