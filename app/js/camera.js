// Live-Kamera. Ohne HTTPS/localhost oder ohne Freigabe nutzt main.js die Foto-Aufnahme des Systems.
export const cameraAvailable = () => Boolean(navigator.mediaDevices?.getUserMedia);

export async function startCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
  });
  video.srcObject = stream;
  await video.play();
}

export function stopCamera(video) {
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
}

export const takePhoto = (video) => createImageBitmap(video);
