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

/** Wo möglich ein echtes Foto in voller Auflösung, sonst das aktuelle Videobild. */
export async function takePhoto(video) {
  if ('ImageCapture' in window) {
    try {
      const photo = await new ImageCapture(video.srcObject.getVideoTracks()[0]).takePhoto();
      const bitmap = await createImageBitmap(photo, { imageOrientation: 'from-image' });
      if (bitmap.width * bitmap.height > video.videoWidth * video.videoHeight) return bitmap;
      bitmap.close();
    } catch (e) { console.warn('Kein Foto möglich, nutze das Videobild.', e); }
  }
  return createImageBitmap(video);
}
