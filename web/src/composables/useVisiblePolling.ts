import { onMounted, onUnmounted } from 'vue'
/** 隐藏时不发起轮询；恢复可见立即读取，不在浏览器生成业务事实。 */
export function useVisiblePolling(refresh:()=>Promise<unknown>,interval=15_000,boundary?:()=>number) {
  let timer: ReturnType<typeof setTimeout> | undefined,disposed=false,running=false
  function schedule() {
    if(timer)clearTimeout(timer)
    if(disposed || document.hidden)return
    timer=setTimeout(tick,Math.max(100,Math.min(interval,boundary?.() ?? interval)))
  }
  async function tick() {
    if(disposed || document.hidden || running)return
    running=true
    try {await refresh()} finally {running=false;schedule()}
  }
  function visibility() {if(timer)clearTimeout(timer);if(!document.hidden)void tick()}
  onMounted(()=>{document.addEventListener('visibilitychange',visibility);void tick()})
  onUnmounted(()=>{disposed=true;if(timer)clearTimeout(timer);document.removeEventListener('visibilitychange',visibility)})
}
