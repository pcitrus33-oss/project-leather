import { Component, type ReactNode } from 'react';

/** Keeps the rest of the site working when the globe can't be drawn (the browser refusing 3D graphics, usually). */
export default class GlobeBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="globe-failed card cartoon" role="alert">
        <b>The globe couldn’t start</b>
        <span>Your browser has switched off 3D graphics for this page. Close every browser window, open it again, and it should be back.</span>
        <button className="btn btn-pink" onClick={() => this.setState({ failed: false })}>
          Try again
        </button>
      </div>
    );
  }
}
