import type { PagesContext } from '../../_shared';
import { handleEarthTiles } from '../_earth';

export const onRequestGet = (context: PagesContext): Promise<Response> => handleEarthTiles(context.request, fetch, context.waitUntil?.bind(context));
