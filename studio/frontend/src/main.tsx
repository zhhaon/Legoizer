import './i18n';
import { createRoot } from 'react-dom/client';
import App from './App';
import { TrainingCredentialsProvider } from './components/TrainingCredentials';
import { ServerRunGuide } from './components/ServerRunGuide';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element not found');
createRoot(container).render(<TrainingCredentialsProvider><App /><ServerRunGuide /></TrainingCredentialsProvider>);
