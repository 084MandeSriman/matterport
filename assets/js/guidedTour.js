import * as THREE from 'three';

// Floor coordinates in metres, view angles in degrees. Reuse the manual
// stair centre lines so both ways of visiting the house follow the same steps.
export function buildTourRoute(entrance, flights) {
  const frames = [];
  let level = -1; // Parking precedes the ground floor at stops[0].
  function add(x, y, z, heading, tilt = -12, hold = 0) {
    const previous = frames.at(-1);
    const position = new THREE.Vector3(x, y + 1.65, z);
    let yaw = THREE.MathUtils.degToRad(heading);
    const pitch = THREE.MathUtils.degToRad(tilt);
    let duration = 0;
    if (previous) {
      const delta = yaw - previous.yaw;
      yaw = previous.yaw + Math.atan2(Math.sin(delta), Math.cos(delta));
      const distance = position.distanceTo(previous.position);
      duration = Math.max(0.18, distance / 1.55, Math.abs(yaw - previous.yaw) / 1.08,
        Math.abs(pitch - previous.pitch) / 0.65);
    }
    frames.push({position, yaw, pitch, duration, hold, level});
  }
  function room(height, views) {
    for (const [x,z,heading,tilt,hold] of views) add(x,height,z,heading,tilt,hold);
  }
  function flight(path, heading, arrival) {
    path.slice(1).forEach(([x,y,z],i) => {
      const last = i === path.length - 2;
      if (last) level++;
      add(x,y,z,last ? arrival : heading, last ? -12 : -5,last ? 0.55 : 0);
    });
  }

  // Front gate, parking bay and the entrance beside the planter.
  room(.127, [[6.23,.35,0,-14,.6],[5,-.4,65],[2.3,-2.5,25,-10,.6],
    [2.3,-2.5,-125],[3,-.6,-105],[6.23,-.85,0,-12,.4]]);
  flight([[6.23,.127,-.85],...entrance],0,0);

  // Lounge, dining, kitchen, utility and prayer room.
  room(1.283, [[6.1,-6.15,48],[4,-6.25,-20,-14,.7],[4,-8.5,-78,-17,.9],
    [4,-8.5,65,-10,.7],[3.6,-10.6,0],[3.6,-12.1,-57,-20,.65],
    [3.6,-13.9,55,-13,.75],[4.33,-14.1,0],[4.33,-15,-85,-12,.6],
    [4.33,-14,135],[3.4,-13.5,115],[2.65,-12.2,90],[1.6,-12.2,90,-12,.8],
    [2.7,-12.2,-80],[3.6,-12,-168],[3.6,-10.5,-165],[3.95,-6.14,-245,-12,.5]]);
  flight(flights[0],90,155);

  // Bedroom 1 and its side room, returning through the same doorway.
  room(2.695, [[.85,-4.65,-148],[2.1,-4.4,-90],[3.3,-4.4,-65,-14,.65],
    [2,-4.4,125],[1.6,-2.4,255,-18,1],[.85,-4.65,0],[.8,-6.14,0,-10,.4]]);
  flight(flights[1],0,-40);
  flight(flights[2],-90,-22);

  // Rear bedroom, dressing area and bathroom.
  room(5.016, [[2.75,-10.8,-52],[3.95,-10.85,0],[3.95,-12.35,38,-16,.9],
    [3.8,-14,77,-17,.7],[3.8,-14,-70],[5.35,-14,-148,-12,.55],
    [5.2,-12.7,-115,-15,.65],[5.2,-14,25],[3.8,-14,138],
    [3.95,-12.3,180],[3.95,-10.85,120],[2.75,-10.8,155],[2.73,-9.57,180]]);
  flight(flights[3],180,180);

  // Front bedroom, balcony and dressing area.
  room(5.372, [[2.7,-4.9,145],[1.5,-3.5,245,-17,1],[2.5,-2.82,200],
    [2.5,-1.65,180,-10,.65],[2.5,-2.83,290],[5.5,-2.85,320],
    [5.55,-4.4,-45,-14,.6],[5.55,-2.85,115],[2.5,-2.85,65],
    [1.6,-3.5,-12],[2.7,-4.9,-5],[2.73,-6.14,75,-10,.45]]);
  flight(flights[4],90,45);
  flight(flights[5],0,-45);
  flight(flights[6],-90,-60);

  // Finish on the terrace, looking back across the open deck.
  room(8.395, [[3.7,-10.6,-30],[3.9,-13.65,-105,-12,.6],
    [5.5,-12,-195],[5,-7,158],[3.5,-3.6,125,-12,.6],[3.5,-3.6,12,-15,1]]);
  return frames;
}

// Interpolate through waypoints with a shared velocity at each join.
// Stop at holds and direction reversals, and avoid overshooting doorways.
function slope(a,b,c,key) {
  if (!a || !c || b.hold) return 0;
  const left = (key(b)-key(a))/b.duration;
  const right = (key(c)-key(b))/c.duration;
  return left * right > 0 ? 2 * left * right / (left + right) : 0;
}

export function sampleTour(frames, i, t, camera) {
  const a = frames[i-1], b = frames[i], c = frames[i+1], d = frames[i+2];
  const k = t*t*(3-2*t);
  function interpolate(key) {
    return THREE.MathUtils.lerp(key(b),key(c),k) + c.duration * t * (1-t) *
      ((1-t)*slope(a,b,c,key) - t*slope(b,c,d,key));
  }
  camera.position.set(interpolate(f=>f.position.x), interpolate(f=>f.position.y),
    interpolate(f=>f.position.z));
  camera.rotation.set(interpolate(f=>f.pitch),interpolate(f=>f.yaw),0,'YXZ');
}
