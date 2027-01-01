import { mount } from './echo.mjs';
import { browser, toast } from './dom.mjs';
import { AudioDevice } from './audio.mjs';
import { drawCore } from './renderer.mjs';

const player = mount(browser, new AudioDevice());
drawCore(player.sample).catch((error) => toast(error.message));
