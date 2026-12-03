// The hero portrait's geometry, in a 400 x 400 reference box: the figure is square and scales with its column, the
// photo disc sits in the middle and the contact cloud orbits it. Everything that draws around the photo reads it
// from here (Tether's --pt-x/-y/-w, Prism's shader prism, Corsa's tach), so they all agree on where the face is.

export const VIEW = { w: 400, h: 400 };
export const PHOTO = { cx: 200, cy: 200, r: 112 };
/** A button's diameter at the full 400px width; tether.css's --pt-cl-size is the same share (17%), clamped. */
export const NODE = 68;
