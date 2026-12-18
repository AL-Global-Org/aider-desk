import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { capabilityName, platformNames, readmeUrl, type Extension, type Listing } from './catalog';
import { ExtensionCard } from './ExtensionCard';
import { ExtensionIcon } from './ExtensionIcon';
import { ExtensionInstall } from './ExtensionInstall';
import styles from './marketplace.module.css';

type Props = { data: { extension: Extension; related: Listing[] } };
const ExtensionDetails = ({ data: { extension, related } }: Props) => {
  return (
    <Layout title={`${extension.name} · Extensions`} description={extension.description}>
      <main className={styles.page}>
        <div className={styles.container}>
          <Link to="/extensions">← All extensions</Link>
          <div className={styles.detail}>
            <header>
              <div className={styles.identity}>
                <ExtensionIcon item={extension} />
                <div>
                  <span className={styles[extension.source]}>{extension.source}</span>
                  <h1>{extension.name}</h1>
                </div>
              </div>
              <p>
                v{extension.version}
                {extension.author && ` · ${extension.author}`}
                {extension.installs !== undefined &&
                  ` · ${extension.installs.toLocaleString('en-US')} ${extension.installs === 1 ? 'install' : 'installs'}`}
              </p>
              <p>{extension.description}</p>
              <div className={styles.tags}>
                {extension.capabilities.map((cap) => (
                  <span key={cap}>{capabilityName(cap)}</span>
                ))}
              </div>
              <p>
                Platforms:{' '}
                {extension.platforms.map((os) => (Object.hasOwn(platformNames, os) ? platformNames[os] : os)).join(', ') || 'All'}
              </p>
              <a href={extension.sourceUrl}>View source on GitHub ↗</a>
            </header>
            <ExtensionInstall key={extension.path} extension={extension} />
          </div>
          {extension.readme && (
            <section aria-label="README" className={styles.readme}>
              <Markdown skipHtml remarkPlugins={[remarkGfm]} urlTransform={readmeUrl(extension)}>
                {extension.readme}
              </Markdown>
            </section>
          )}
          {related.length > 0 && (
            <section>
              <h2>Related extensions</h2>
              <div className={styles.grid}>
                {related.map((item) => (
                  <ExtensionCard item={item} key={item.path} />
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </Layout>
  );
};

export default ExtensionDetails;
