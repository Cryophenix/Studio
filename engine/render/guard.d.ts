export interface FrameWatch {
  begin(drawing: boolean): void;
  end(drew: boolean, frame: { elapsedMs: number; settled: boolean }): void;
}

export const guardLimits: { steadyFps: number; steadyMinutes: number; slowFrameMs: number; graphicsMB: number };

export function watchFrames(gl: WebGL2RenderingContext, reactions: { stepDown(why: string): void; cooled(text: string): void; timed?(ms: number): void }): FrameWatch;
