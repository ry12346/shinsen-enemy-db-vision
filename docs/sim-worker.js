// 真戦 作戦室：模擬戦の計算係（Web Worker）
// 画面とは別の処理で、計算部分 ri/ri-core.js の eC（まとめて戦わせる）だけを行う。
// sim.js から { id, a, b, options } を受け取り、{ id, result } か { id, error } を返す。
// 画面側と同じ計算部分を使うので、結果のばらつきの幅も画面側で計算したときと同じ（eC は呼ぶたびに乱数の種を自分で決める）。
import * as RI from "./ri/ri-core.js?v=2.10.14";

self.onmessage = (event) => {
  const { id, a, b, options } = event.data ?? {};
  try {
    self.postMessage({ id, result: RI.eC(a, b, options) });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};

// 読み込みが終わったことを知らせる（読み込めないブラウザでは、画面側の計算に切り替える）
self.postMessage({ ready: true });
