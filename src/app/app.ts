import { Game } from '../features/game';

/**
 * Focused single-view root application mounting the 100dvh 3D Quiz Drive stage.
 */
export class App {
  private game: Game;

  constructor(container: HTMLElement) {
    container.textContent = '';
    this.game = new Game(container);
  }

  public destroy(): void {
    this.game.destroy();
  }
}
