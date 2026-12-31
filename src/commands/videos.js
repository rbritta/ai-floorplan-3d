// Videos of the 3D view: the ones recorded on the page, and new ones made from a take written by hand.
import fs from 'node:fs';
import { fail, parseJson } from '../house.js';
import { listVideos, addTake, renderVideo, removeVideo, beingMade, KEEP_DAYS } from '../videos.js';
import { configFor } from './render.js';

export default [
  {
    name: 'videos',
    group: 'See (JPEG image)',
    usage: 'videos',
    help: `the videos recorded on the 3D page (Record): state and file; kept ${KEEP_DAYS} days`,
    args: [0, 0],
    run: ({ house, out }) => {
      const list = listVideos(house().folder);
      out(
        list.length
          ? list
              .map(
                v =>
                  `${v.id} ${v.state}${v.state === 'rendering' ? ` ${Math.round(v.progress * 100)}%` : ''} ${v.duration}s` +
                  ` ${v.scenario || 'current'}${v.file ? ` ${v.file}` : ''}${v.error ? ` (${v.error})` : ''} until ${v.expires.slice(0, 10)}`,
              )
              .join('\n')
          : 'no videos: Record on the 3D page, or video <take.json>',
        { videos: list },
      );
    },
  },
  {
    name: 'video-remove',
    group: 'See (JPEG image)',
    usage: 'video-remove <id>',
    help: 'take a video away: its take and its file (one being made: delete it on the 3D page, which stops it)',
    more:
      'A video left as rendering by a server or a video command that stopped is not being made any more: it is\n' +
      '  taken away like any other (a server that starts makes it again first, if it is still there).',
    args: [1, 1],
    run: ({ house, args, out }) => {
      const H = house(),
        v = listVideos(H.folder).find(x => x.id === args[0]);
      if (!v) throw fail(`no video ${args[0]}; videos lists them`, 404);
      if (beingMade(H.folder, v))
        throw fail(
          `${v.id} is being made: delete it on the 3D page, which stops it (or stop the video command that makes it)`,
        );
      removeVideo(H.folder, v.id);
      out(`${v.id} removed`, { id: v.id, removed: true });
    },
  },
  {
    name: 'video',
    group: 'See (JPEG image)',
    usage: 'video <take.json>',
    help: 'make a video (mp4, 30 fps, 1920 wide) of a take: a camera path and what is switched on the way',
    more:
      'A take is { w, h, duration, glide, start: { scenario, layers, cam }, events: [...] }, times in seconds:\n' +
      '  cam { p: [x, y, z], q: [x, y, z], f } is where the camera stands, the point it looks at and its field of view;\n' +
      '  3D x is plan x, 3D z is plan y, 3D y is the height. w and h are the size of the view in pixels (1280 x 720).\n' +
      '  events: { t, cam } moves the camera; { t, act, cap } switches something and says it in a caption:\n' +
      '  act scenario (id), layers (state { hide: [...], night, labels }), view (v open|top|front|low), enter (id),\n' +
      '  select (id), level (v), variant (id of a piece, k its state, v true|false: { act: "variant", id: "dw",\n' +
      '  k: "open", v: true } opens a dishwasher). One event may do both ({ t, cam, act, ... }): the camera is there\n' +
      '  and the thing is switched at that moment. With glide: true the camera glides between camera events however\n' +
      '  far apart (a recorded take holds still across a pause instead). Needs ffmpeg; the video lands in videos/.',
    args: [1, 1],
    run: async ({ house, args, out }) => {
      let take;
      try {
        take = parseJson(fs.readFileSync(args[0], 'utf8'));
      } catch (e) {
        throw fail(`${args[0]}: ${e.message}`);
      }
      // made here and now: the take is born as this command's, so a server running beside it leaves it alone
      const H = house(),
        id = addTake(H.folder, (take && take.take) || take, new Date(), { mine: true }),
        file = await renderVideo({ ...configFor(house), id });
      out(`${id}: ${file}`, { id, file });
    },
  },
];
