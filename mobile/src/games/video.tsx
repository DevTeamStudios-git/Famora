import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useClient } from '../client';
import { embedUrl, videoPositionMs, watchUrl, type SlideState, type VideoSource } from '../builder';
import { t } from '../i18n';
import { radius, space, TARGET } from '../theme';
import { Button, usePalette } from '../ui';

// Plays a slide's video in a web view and keeps it close to the host's.
//
// The page inside is ours: it holds either a <video> (uploads) or the
// provider's embed, whose address embedUrl() builds from a checked video id.
// Nothing a quiz's author typed is ever placed in the page.

const DRIFT_SECONDS = 1.5;
const LOAD_TIMEOUT_MS = 15_000;

/** Values go in as JSON; "<" is escaped so none can close the script. */
const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

function page(kind: VideoSource['kind'], src: string, controls: boolean, muted: boolean) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe,video{position:absolute;inset:0;width:100%;height:100%;border:0;${
    controls ? '' : 'pointer-events:none'
  }}</style></head><body><script>
(function(){
var kind=${json(kind)},src=${json(src)},controls=${json(controls)},muted=${json(muted)},at=0,el;
var say=function(type,data){window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:type},data||{})))};
if(kind==='upload'){
  el=document.createElement('video');el.src=src;el.controls=controls;el.muted=muted;el.playsInline=true;el.preload='auto';
  el.onloadedmetadata=function(){say('ready')};el.onerror=function(){say('error')};
  el.onplaying=function(){say('playing')};el.onpause=function(){say('paused')};el.onended=function(){say('ended')};
  el.ontimeupdate=function(){at=el.currentTime};
  document.body.appendChild(el);
  window.quizora={play:function(){el.play().catch(function(){say('blocked')})},pause:function(){el.pause()},seek:function(s){el.currentTime=s},mute:function(m){el.muted=m},at:function(){return at}};
  return;
}
el=document.createElement('iframe');el.src=src;el.allow='autoplay; encrypted-media; fullscreen';el.referrerPolicy='strict-origin-when-cross-origin';
document.body.appendChild(el);
var origin=new URL(src).origin,post=function(m){el.contentWindow.postMessage(JSON.stringify(m),origin)};
var yt=function(f,a){post({event:'command',func:f,args:a||[]})};
window.quizora=kind==='youtube'
 ?{play:function(){yt('playVideo')},pause:function(){yt('pauseVideo')},seek:function(s){yt('seekTo',[s,true])},mute:function(m){yt(m?'mute':'unMute')},at:function(){return at}}
 :{play:function(){post({method:'play'})},pause:function(){post({method:'pause'})},seek:function(s){post({method:'setCurrentTime',value:s})},mute:function(m){post({method:'setMuted',value:m})},at:function(){return at}};
el.onload=function(){if(kind==='youtube'){post({event:'listening',id:1,channel:'widget'});['onReady','onStateChange','onError'].forEach(function(n){yt('addEventListener',[n])})}};
window.addEventListener('message',function(e){
  if(e.origin!==origin)return;var d;try{d=typeof e.data==='string'?JSON.parse(e.data):e.data}catch(x){return}
  if(kind==='youtube'){
    var i=d.info;
    if(d.event==='onReady'||d.event==='initialDelivery')say('ready');
    if(d.event==='onError')say('error');
    if(i&&typeof i==='object'&&typeof i.currentTime==='number')at=i.currentTime;
    var s=d.event==='onStateChange'?i:i&&typeof i==='object'?i.playerState:undefined;
    if(s===1)say('playing');else if(s===2)say('paused');else if(s===0)say('ended');
  }else{
    if(d.event==='ready'){['play','pause','finish','timeupdate','error'].forEach(function(n){post({method:'addEventListener',value:n})});say('ready')}
    else if(d.event==='play')say('playing');else if(d.event==='pause')say('paused');else if(d.event==='finish')say('ended');
    else if(d.event==='error')say('error');else if((d.event==='timeupdate'||d.event==='playProgress')&&d.data)at=d.data.seconds||at;
  }
});
})();
</script></body></html>`;
}

export function VideoPlayer({
  source,
  uploadUrl,
  loadingUrl,
  title,
  video,
  now,
  role,
  follow,
  controls,
  onEnded,
  onFailed,
}: {
  source: VideoSource | null;
  uploadUrl: string | null;
  /** The upload's link is still on its way. */
  loadingUrl: boolean;
  title: string;
  /** The host's playback; ignored when `follow` is off. */
  video: SlideState['video'];
  now: () => number;
  /** `viewer`: a video on its own, outside a game. */
  role: 'host' | 'player' | 'viewer';
  follow: boolean;
  controls: boolean;
  onEnded?: () => void;
  /** Whether the "can't play here" message is showing. */
  onFailed?: (failed: boolean) => void;
}) {
  const { server } = useClient();
  const c = usePalette();
  const web = useRef<React.ComponentRef<typeof WebView>>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  // Taking long. The message shows, but a player that still arrives wins.
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // One room, many phones: only the host's device makes sound at first.
  const [muted, setMuted] = useState(role === 'player');
  const src = source ? (source.kind === 'upload' ? uploadUrl : embedUrl(source, { controls, origin: server })) : null;
  const html = useMemo(
    () => (source && src ? page(source.kind, src, controls, role === 'player') : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh link to the same upload must not restart it
    [source?.kind, !!src, controls],
  );
  const broken = !source || phase === 'error' || (source.kind === 'upload' && !uploadUrl && !loadingUrl);
  const failed = broken || (slow && phase === 'loading');

  const run = useCallback((script: string) => web.current?.injectJavaScript(`window.quizora&&(${script});true;`), []);
  const latest = useRef({ onEnded, onFailed });
  latest.current = { onEnded, onFailed };
  useEffect(() => latest.current.onFailed?.(failed), [failed]);

  useEffect(() => {
    if (phase !== 'loading' || !html) return;
    const timer = setTimeout(() => setSlow(true), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, html]);
  useEffect(() => {
    if (phase === 'ready') run(`quizora.mute(${muted})`);
  }, [phase, muted, run]);

  // Follow the host; seek only on a noticeable drift.
  const stamp = video ? `${video.status}:${video.at}` : '';
  const target = () => (video ? videoPositionMs(video, now()) / 1000 : 0).toFixed(2);
  const sync = () => run(`Math.abs(quizora.at()-${target()})>${DRIFT_SECONDS}&&quizora.seek(${target()})`);
  useEffect(() => {
    if (phase !== 'ready' || !follow || !video) return;
    if (video.status === 'playing') {
      sync();
      run('quizora.play()');
      const drift = setInterval(sync, 5_000);
      const unblock = setTimeout(() => setBlocked(true), 3_000);
      return () => {
        clearInterval(drift);
        clearTimeout(unblock);
      };
    }
    run('quizora.pause()');
    if (video.status !== 'ended') sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamp` is the host's last action
  }, [phase, follow, stamp, run]);

  const onMessage = (event: WebViewMessageEvent) => {
    let type: unknown;
    try {
      type = (JSON.parse(event.nativeEvent.data) as { type?: unknown }).type;
    } catch {
      return;
    }
    if (type === 'ready') setPhase(p => (p === 'error' ? p : 'ready'));
    else if (type === 'error') setPhase('error');
    else if (type === 'playing') {
      setPlaying(true);
      setBlocked(false);
    } else if (type === 'paused') setPlaying(false);
    else if (type === 'blocked') setBlocked(true);
    else if (type === 'ended') {
      setPlaying(false);
      latest.current.onEnded?.();
    }
  };

  const box = { width: '100%', aspectRatio: 16 / 9, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' } as const;
  const link = source ? watchUrl(source) : null;
  const fallback = failed ? (
      <View testID="video-fallback" accessibilityLiveRegion="polite" style={[broken ? box : { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' }, { alignItems: 'center', justifyContent: 'center', gap: 6, padding: 16 }]}>
        <Text style={{ color: '#fff', fontSize: 17 * c.fontScale, fontWeight: '600', textAlign: 'center' }}>{t("This video can't play here")}</Text>
        <Text style={{ color: '#d5d9e0', fontSize: 14 * c.fontScale, textAlign: 'center' }}>
          {role === 'host'
            ? t('It may be private, removed or blocked from other sites. You can move on to the next slide.')
            : role === 'viewer'
            ? t('It may be private, removed or blocked from other sites.')
            : t("Watch it on the host's screen. The game goes on from there.")}
        </Text>
        {link ? (
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(link)} style={{ minHeight: TARGET, justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '600', textDecorationLine: 'underline' }}>{t('Open the video')}</Text>
          </Pressable>
        ) : null}
      </View>
  ) : null;
  if (broken) return fallback;
  return (
    <View style={box} accessibilityLabel={title || t('Video')}>
      {html ? (
        <WebView
          ref={web}
          testID="video-web"
          source={{ html, baseUrl: server }}
          originWhitelist={['https://*', 'about:*']}
          // The page itself never navigates: links open nowhere, popups are off.
          onShouldStartLoadWithRequest={request => request.isTopFrame === false || request.url === 'about:blank' || request.url.replace(/\/$/, '') === server.replace(/\/$/, '')}
          setSupportMultipleWindows={false}
          allowFileAccess={false}
          geolocationEnabled={false}
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          scrollEnabled={false}
          onMessage={onMessage}
          onError={() => setPhase('error')}
          style={{ flex: 1, backgroundColor: '#000' }}
        />
      ) : null}
      {fallback}
      {phase === 'loading' && !slow ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color="#fff" />
        </View>
      ) : null}
      {phase === 'ready' && blocked && !playing && follow && video?.status === 'playing' ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 10, alignItems: 'center' }}>
          <Button
            onPress={() => {
              setBlocked(false);
              run(`quizora.seek(${target()}),quizora.play()`);
            }}
          >
            {t('Tap to join the video')}
          </Button>
        </View>
      ) : null}
      {phase === 'ready' && !controls ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: !muted }}
          onPress={() => setMuted(!muted)}
          style={{ position: 'absolute', top: 8, right: 8, minHeight: TARGET, paddingHorizontal: space.lg, borderRadius: radius.full, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' }}
        >
          <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>{muted ? t('Sound off') : t('Sound on')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
