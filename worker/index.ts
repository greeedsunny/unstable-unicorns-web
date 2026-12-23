import type { DurableObjectNamespace, Fetcher, Request as CfRequest } from '@cloudflare/workers-types';
import { GameRoom } from './roomDO';

export { GameRoom };

export interface Env {
    GAME_ROOM: DurableObjectNamespace;
    ASSETS: Fetcher;
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);

        // WebSocket 與房間 API 路由：/ws/ABCD 或 /api/room/ABCD
        if (url.pathname.startsWith('/ws/') || url.pathname.startsWith('/api/room/')) {
            const segments = url.pathname.split('/').filter(Boolean);
            const roomCode = (segments[segments.length - 1] || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

            if (roomCode.length !== 4) {
                return new Response(JSON.stringify({ error: '房號必須為 4 碼英數' }), {
                    status: 400,
                    headers: { 'content-type': 'application/json' },
                });
            }

            const id = env.GAME_ROOM.idFromName(roomCode);
            const stub = env.GAME_ROOM.get(id);
            const forwardUrl = new URL(request.url);
            forwardUrl.searchParams.set('code', roomCode);

            const forwardReq = new Request(forwardUrl.toString(), request);
            const resp = await stub.fetch(forwardReq as unknown as CfRequest);
            return resp as unknown as Response;
        }

        // 其餘請求交由靜態前端（React 打包檔案）處理
        const assetResp = await env.ASSETS.fetch(request as unknown as CfRequest);
        return assetResp as unknown as Response;
    },
};