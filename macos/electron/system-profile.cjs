// Looks at this computer and suggests a local speech model for it.
// Sizes mirror python/model_catalog.py; ids mirror electron/local-models.cjs.
const GB = 1024 ** 3;

const MODEL_GUIDE = Object.freeze([
  { id: 'tiny', name: 'Tiny', sizeGb: 0.08, minMemoryGb: 2, speed: 'Fastest', accuracy: 'Basic', needs: 'Any computer', languages: 'All languages' },
  { id: 'base', name: 'Base', sizeGb: 0.15, minMemoryGb: 2, speed: 'Very fast', accuracy: 'Fair', needs: 'Any computer', languages: 'All languages' },
  { id: 'small', name: 'Small', sizeGb: 0.5, minMemoryGb: 6, speed: 'Fast', accuracy: 'Good', needs: '8 GB memory', languages: 'All languages' },
  { id: 'small.en', name: 'Small (English)', sizeGb: 0.5, minMemoryGb: 6, speed: 'Fast', accuracy: 'Good', needs: '8 GB memory', languages: 'English only' },
  { id: 'medium', name: 'Medium', sizeGb: 1.5, minMemoryGb: 12, speed: 'Slower', accuracy: 'Very good', needs: '16 GB memory', languages: 'All languages' },
  { id: 'medium.en', name: 'Medium (English)', sizeGb: 1.5, minMemoryGb: 12, speed: 'Slower', accuracy: 'Very good', needs: '16 GB memory', languages: 'English only' },
  { id: 'distil-large-v3', name: 'Distil Large v3', sizeGb: 1.5, minMemoryGb: 12, speed: 'Fast with a graphics card', accuracy: 'Excellent', needs: '16 GB memory; NVIDIA graphics card recommended', languages: 'English only' },
  { id: 'large-v3-turbo', name: 'Large v3 Turbo', sizeGb: 1.6, minMemoryGb: 12, speed: 'Fast with a graphics card', accuracy: 'Best', needs: '16 GB memory; NVIDIA graphics card recommended', languages: 'All languages' },
]);

function recommendModel({ memoryBytes = 0, cpuCount = 1, gpuReady = false, freeDiskBytes = Infinity, downloaded = [] } = {}) {
  const memoryGb = Math.round(memoryBytes / GB);
  const have = new Set(downloaded);
  const fitsDisk = model => have.has(model.id) || freeDiskBytes >= (model.sizeGb + 0.2) * GB;
  const fitsMemory = model => memoryBytes >= model.minMemoryGb * GB;
  // Ideal choice for this hardware, before looking at disk space or existing downloads.
  let ideal = 'base', reason = `This computer has ${memoryGb} GB of memory, so a light model will keep dictation responsive.`;
  if (memoryBytes >= 6 * GB && cpuCount >= 4) { ideal = 'small'; reason = `With ${memoryGb} GB of memory and ${cpuCount} processor threads, Small gives good accuracy at comfortable speed.`; }
  if (memoryBytes >= 12 * GB && gpuReady) { ideal = 'large-v3-turbo'; reason = `Your graphics card is ready for speech recognition and you have ${memoryGb} GB of memory, so the most accurate model will still be fast.`; }
  const order = MODEL_GUIDE.map(model => model.id);
  // A larger multilingual model that is already here and suits the hardware beats a new download.
  const usable = MODEL_GUIDE.filter(model => have.has(model.id) && fitsMemory(model) && !model.id.endsWith('.en') && model.id !== 'distil-large-v3'
    && (gpuReady || !['large-v3-turbo'].includes(model.id)) && order.indexOf(model.id) >= order.indexOf(ideal));
  let recommended = ideal;
  if (usable.length) { recommended = usable[0].id; reason = `${usable[0].name} is already downloaded and suits this computer.`; }
  else if (!fitsDisk(MODEL_GUIDE.find(model => model.id === ideal))) {
    const fallback = ['small', 'base', 'tiny'].map(id => MODEL_GUIDE.find(model => model.id === id)).find(model => order.indexOf(model.id) < order.indexOf(ideal) && fitsDisk(model) && fitsMemory(model));
    recommended = fallback ? fallback.id : '';
    reason = fallback ? `There is not enough free disk space for the ideal model, so ${fallback.name} is suggested instead.` : 'There is not enough free disk space to download a speech model. Free up some space, then try again.';
  }
  return { recommended, reason, memoryGb, cpuCount, gpuReady,
    models: MODEL_GUIDE.map(model => ({ ...model, recommended: model.id === recommended, downloaded: have.has(model.id), fitsDisk: fitsDisk(model), fitsMemory: fitsMemory(model) })) };
}

module.exports = { recommendModel, MODEL_GUIDE };
