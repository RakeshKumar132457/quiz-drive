import './shared/styles/variables.css';
import './shared/styles/global.css';
import { App } from './app/app';

function mountApp(): void {
  const appContainer = document.querySelector<HTMLDivElement>('#app');
  if (appContainer) {
    new App(appContainer);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountApp);
} else {
  mountApp();
}
