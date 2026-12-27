import { mountWeatherPage } from '../frontend/weather-page.ts';
import { mountQuickstart } from '../frontend/quickstart.ts';

mountWeatherPage(globalThis, mountQuickstart(document, location.origin));
