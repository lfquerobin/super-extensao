const { domainEditorMarkup } = require('./domain-editor.js');
const { escape } = require('./async-state.js');
const messages = require('../_locales/pt_BR/messages.json');

const panels = {
  history: {
    tab: 'history', prefix: 'history', title: 'uiHistorySites',
    description: 'uiHistorySitesHelp',
  },
  cookies: {
    tab: 'exceptions', prefix: '', title: 'uiKeepcookiesbywebsite78b44',
    description: 'uiCookiesforthewebsitesin80c36', scope: 'uiCookiesareprotectedforthe852f6',
    reminder: 'uiAddinganexceptiondoesnot95152',
  },
  cache: {
    tab: 'cache', prefix: 'cache', title: 'uiKeepCacheBySite',
    description: 'uiKeepCacheBySiteDescription',
  },
  localStorage: {
    tab: 'local-storage', prefix: 'localStorage', title: 'uiKeepLocalStorageBySite',
    description: 'uiKeepLocalStorageBySiteDescription',
  },
};

function cleanupPanel(type) {
  if (!Object.hasOwn(panels, type)) throw new Error('Invalid cleanup panel');
  const { tab, prefix, title, description, scope = 'uiExactCleanupScope',
    reminder = 'uiCleanupExceptionDoesNotEnable' } = panels[type];
  const id = key => prefix ? prefix + key[0].toUpperCase() + key.slice(1) : key;
  const text = key => escape(messages[key].message);
  const editor = domainEditorMarkup({
    form: true, importLink: true,
    ids: {
      form: id('domainForm'), input: id('domainInput'), count: id('listCount'),
      list: id('domainList'), empty: id('emptyList'), import: id('goImport'), search:id('domainSearch'),
    },
    labels: {
      domain: 'Domínio ou URL', add: 'Adicionar', count: '0 domínios',
      empty: 'Nenhum domínio nesta lista.', import: 'Importar de favoritos →', search:text('uiFilterbydomain39fd8'),
    },
    markers: {
      domain: 'uiDomainorURL10cc7', add: 'uiAddfadcf',
      empty: 'uiNodomainsinthislist5b710', import: 'uiImportfrombookmarksa9c2c', search:'uiFilterbydomain39fd8',
    },
  });
  return `<section id="panel-${tab}" aria-labelledby="tab-${tab}" hidden>
    <ui-heading class="section-heading"><ui-title id="${id('filterTitle')}" data-i18n="${title}">${text(title)}</ui-title></ui-heading>
    <ui-note id="${id('filterInactive')}" class="filter-inactive" data-i18n="uiCleanupFilterDisabled" hidden>${text('uiCleanupFilterDisabled')}</ui-note>
    <details class="cleanup-scope-help"${type === 'cookies' ? ' open' : ''}>
      <summary data-i18n="uiCleanupExpandScope">${text('uiCleanupExpandScope')}</summary>
      <ui-note data-i18n="${description}">${text(description)}</ui-note>
      <ui-note class="scope" data-i18n="${scope}">${text(scope)}</ui-note>
      <ui-note data-i18n="${reminder}">${text(reminder)}</ui-note>
    </details>
    <ui-fieldset id="${id('filterEditor')}" class="cleanup-site-filter" aria-labelledby="${id('filterTitle')}">
      <ui-field for="${id('listMode')}"><span data-i18n="uiCleanupListMode">${text('uiCleanupListMode')}</span>
        <ui-control as="select" id="${id('listMode')}" aria-describedby="${id('listModeHelp')}">
          <option value="exclude" data-i18n="uiCleanupExclude">${text('uiCleanupExclude')}</option>
          <option value="include" data-i18n="uiCleanupInclude">${text('uiCleanupInclude')}</option>
        </ui-control>
      </ui-field>
      <ui-note id="${id('listModeHelp')}" role="status"></ui-note>
      <ui-note id="${id('mirrorNotice')}" hidden></ui-note>
      ${editor}
      <ui-actions><ui-button class="ui-button-danger" id="${id('clearExclusions')}" data-i18n="uiCleanupClearList">${text('uiCleanupClearList')}</ui-button></ui-actions>
    </ui-fieldset>
    <ui-button id="${id('filterRetry')}" data-i18n="uiCleanupRetry" hidden>${text('uiCleanupRetry')}</ui-button>
  </section>`;
}

module.exports = { cleanupPanel };
