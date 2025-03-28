import { PLAYER_SPEED, GROUND_Y_PERCENT } from 'config';

// --- Global Variables ---
const gameContainer = document.getElementById('game-container');
const controls = document.getElementById('controls');
const assetPromptInput = document.getElementById('asset-prompt');
const addAssetBtn = document.getElementById('add-asset-btn');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingMessage = document.getElementById('loading-message');
const characterCreator = document.getElementById('character-creator');
const characterPromptInput = document.getElementById('character-prompt');
const generateCharacterBtn = document.getElementById('generate-character-btn');
const characterPreview = document.getElementById('character-preview');
const characterImg = document.getElementById('character-img');
const characterCanvas = document.getElementById('character-canvas');
const confirmCharacterBtn = document.getElementById('confirm-character-btn');
const characterPreviewText = characterPreview.querySelector('p');

const room = new WebsimSocket();
let worldOffset = 0;
let playerWorldX = window.innerWidth / 2;
let targetWorldOffset = 0;
let generatedCharacterUrl = null;
let processedCharacterDataUrl = null;
let gameInitialized = false;
let animationFrameId = null;
let playerUpdateTimeout = null;


// --- Utility Functions ---
function showLoading(message = 'Loading...') {
  loadingMessage.textContent = message;
  loadingOverlay.style.display = 'flex';
}

function hideLoading() {
  loadingOverlay.style.display = 'none';
}

// --- Background Removal Logic ---
async function removeWhiteBackground(imageUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.onload = () => {
            const canvas = characterCanvas;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const targetWidth = Math.min(img.width, 200);
            const targetHeight = (img.height / img.width) * targetWidth;
            canvas.width = targetWidth;
            canvas.height = targetHeight;

            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            try {
                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const data = imageData.data;
                const tolerance = 40;
                const visited = new Uint8Array(canvas.width * canvas.height);

                // Initial points for flood fill (corners)
                const queue = [
                    [0, 0], [canvas.width - 1, 0], [0, canvas.height - 1], [canvas.width - 1, canvas.height - 1]
                ]; 

                 function getPixelIndex(x, y) {
                     return (y * canvas.width + x);
                 }

                function isNearWhite(x, y) {
                    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) return false;
                    const index = getPixelIndex(x, y) * 4; 
                    return data[index] > 255 - tolerance &&
                           data[index + 1] > 255 - tolerance &&
                           data[index + 2] > 255 - tolerance;
                 }

                 let count = 0;
                 const maxIterations = canvas.width * canvas.height * 5; 

                while (queue.length > 0 && count++ < maxIterations) {
                    const [x, y] = queue.shift();

                    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) {
                         continue; 
                    }

                    const pixelIndex = getPixelIndex(x,y); 
                     if (visited[pixelIndex] || !isNearWhite(x, y)) {
                        continue; 
                    }

                    visited[pixelIndex] = 1; 
                    data[pixelIndex * 4 + 3] = 0; 

                    queue.push([x + 1, y]);
                    queue.push([x - 1, y]);
                    queue.push([x, y + 1]);
                    queue.push([x, y - 1]);
                }

                 if (count >= maxIterations) {
                     console.warn("Flood fill reached max iterations, might be incomplete.");
                 }

                ctx.putImageData(imageData, 0, 0);
                canvas.style.display = 'block'; 
                characterImg.style.display = 'none'; 
                resolve(canvas.toDataURL('image/png')); 
            } catch (error) {
                console.error("Error processing image in canvas:", error);
                characterImg.src = imageUrl; 
                characterImg.style.display = 'block';
                canvas.style.display = 'none';
                resolve(imageUrl); 
            }
        };
        img.onerror = (err) => {
            console.error("Error loading image for background removal:", err);
             characterPreviewText.textContent = "Error loading image.";
             characterImg.style.display = 'none'; 
             canvas.style.display = 'none';
             reject(err); 
        };
        img.src = imageUrl; 
    });
}


// --- Character Creation ---
async function generateCharacter() {
    const prompt = characterPromptInput.value.trim();
    if (!prompt) {
        alert('Please enter a character description.');
        return;
    }

    generateCharacterBtn.disabled = true;
    confirmCharacterBtn.disabled = true;
    characterPreviewText.textContent = 'Generating...';
    characterImg.src = ''; 
    characterImg.style.display = 'none'; 
    characterCanvas.style.display = 'none'; 
    showLoading('Generating character image...');

    try {
        const result = await websim.imageGen({
             prompt: `${prompt}, simple paper cutout style character, white background, high contrast edges`,
             aspect_ratio: "1:1",
             width: 256, 
             height: 256
        });
        generatedCharacterUrl = result.url;
        console.log("Character generated:", generatedCharacterUrl);
        characterPreviewText.textContent = 'Removing background...';
         showLoading('Processing character image...'); 

        processedCharacterDataUrl = await removeWhiteBackground(generatedCharacterUrl);
         console.log("Background removal complete.");
        characterPreviewText.textContent = ''; 
        confirmCharacterBtn.disabled = false;

    } catch (error) {
        console.error('Error during character generation or processing:', error);
        alert('Failed to create character. Please check the console and try again.');
        characterPreviewText.textContent = 'Creation failed. Try again.';
        characterImg.src = '';
        characterImg.style.display = 'none';
        characterCanvas.style.display = 'none';
        processedCharacterDataUrl = null; 
    } finally {
        generateCharacterBtn.disabled = false; 
        hideLoading();
    }
}


async function confirmCharacter() {
     if (!processedCharacterDataUrl) {
         console.error("Cannot confirm character: No processed character data available.");
         alert("Character processing incomplete. Please generate again.");
         return;
     }

    confirmCharacterBtn.disabled = true; 
     showLoading('Saving character...');
    try {
        const fetchRes = await fetch(processedCharacterDataUrl);
        const blob = await fetchRes.blob();
        const username = room.peers[room.clientId]?.username || 'user';
        const filename = `character-${username}-${Date.now()}.png`;
        const file = new File([blob], filename, { type: "image/png" });
        console.log("Uploading processed character image...");
        const uploadedUrl = await websim.upload(file); 
        console.log("Character image uploaded:", uploadedUrl);

        const initialX = playerWorldX; 
        await room.updatePresence({
             characterUrl: uploadedUrl, 
             x: initialX, 
             characterSet: true 
         });
        console.log("Presence updated with character URL and position.");

        characterCreator.style.display = 'none'; 
        if (!gameInitialized) {
             initGame(); 
        } else {
             controls.style.display = 'flex';
        }

    } catch (error) {
        console.error("Error confirming/saving character:", error);
        alert("Failed to save character. Please check the console and try again.");
        confirmCharacterBtn.disabled = false; 
    } finally {
        hideLoading();
    }
}


// --- Game World Rendering ---
function renderWorld() {
    worldOffset += (targetWorldOffset - worldOffset) * 0.1;

    const worldObjects = room.collection('world_object').getList();
    const displayedObjectElements = gameContainer.querySelectorAll('.world-object');
    const currentObjectIds = new Set(worldObjects.map(obj => obj.id));
    const displayedObjectIds = new Set();

    worldObjects.forEach(obj => {
        const elementId = `obj-${obj.id}`;
        let element = document.getElementById(elementId);
        if (!element) {
            element = document.createElement('div');
            element.id = elementId;
            element.classList.add('world-object');
            const img = document.createElement('img');
             img.onload = () => { 
                 const screenX = obj.x - worldOffset;
                 element.style.left = `${screenX}px`;
                 element.style.bottom = `${GROUND_Y_PERCENT}%`;
             };
             img.onerror = () => { 
                console.error(`Failed to load image for object ${obj.id}: ${obj.imageUrl}`);
                element.remove(); 
            };
            img.src = obj.imageUrl;
            img.alt = obj.prompt;
            element.appendChild(img);
            gameContainer.appendChild(element);

             img.addEventListener('mouseenter', () => img.style.filter = 'drop-shadow(2px 2px 3px rgba(0,0,0,0.3)) brightness(1.1)');
             img.addEventListener('mouseleave', () => img.style.filter = 'drop-shadow(2px 2px 3px rgba(0,0,0,0.3))');
        } else {
             const screenX = obj.x - worldOffset;
            element.style.left = `${screenX}px`;
             element.style.bottom = `${GROUND_Y_PERCENT}%`;
        }
        displayedObjectIds.add(obj.id); 
    });

    displayedObjectElements.forEach(element => {
        const id = element.id.split('-')[1];
        if (!currentObjectIds.has(id)) {
            element.remove();
        }
    });

    const presence = room.presence; 
    const peers = room.peers; 
    const displayedPlayerElements = gameContainer.querySelectorAll('.player');
    const currentPlayerClientIds = new Set(Object.keys(presence));
    const displayedPlayerClientIds = new Set();


    for (const clientId in presence) {
         const playerData = presence[clientId];
         const peerInfo = peers[clientId];

        if (!playerData || !playerData.characterSet || !playerData.characterUrl || !peerInfo) {
             const element = document.getElementById(`player-${clientId}`);
             if (element) element.remove();
             continue; 
         }

        const elementId = `player-${clientId}`;
        let element = document.getElementById(elementId);

        if (!element) {
            element = document.createElement('div');
            element.id = elementId;
            element.classList.add('player');

            const img = document.createElement('img');
            img.alt = peerInfo.username;
             img.onerror = () => { 
                 console.error(`Failed to load character image for ${peerInfo.username}: ${playerData.characterUrl}`);
                 img.alt = `${peerInfo.username} (Image failed)`;
                 // element.remove();
             };

            const usernameSpan = document.createElement('span');
            usernameSpan.classList.add('username');

            element.appendChild(img);
            element.appendChild(usernameSpan);
            gameContainer.appendChild(element);
        }

         const imgElement = element.querySelector('img');
         if (imgElement.src !== playerData.characterUrl) {
             imgElement.src = playerData.characterUrl;
         }

         element.querySelector('.username').textContent = peerInfo.username;

        const playerScreenX = playerData.x - worldOffset;
         element.style.left = `${playerScreenX}px`;
         element.style.bottom = `${GROUND_Y_PERCENT}%`;

         displayedPlayerClientIds.add(clientId); 
    }

    displayedPlayerElements.forEach(element => {
        const clientId = element.id.split('-')[1];
        if (!peers[clientId]) {
            element.remove();
        }
    });

    animationFrameId = requestAnimationFrame(renderWorld);
}

// --- Player Movement ---
const keysPressed = {};

function handleKeyDown(event) {
     if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') {
         return;
     }
    keysPressed[event.key.toLowerCase()] = true;
}

function handleKeyUp(event) {
    keysPressed[event.key.toLowerCase()] = false;
}

function updatePlayerMovement() {
    if (!gameInitialized) return; 

    let dx = 0; 

    if (keysPressed['a'] || keysPressed['arrowleft']) {
        dx -= PLAYER_SPEED;
    }
    if (keysPressed['d'] || keysPressed['arrowright']) {
        dx += PLAYER_SPEED;
    }

    if (dx !== 0) {
        playerWorldX += dx; 

         targetWorldOffset = playerWorldX - window.innerWidth / 2;

        if (!playerUpdateTimeout) {
            room.updatePresence({ x: playerWorldX }); 
            playerUpdateTimeout = setTimeout(() => {
                 playerUpdateTimeout = null; 
            }, 100); 
        }
    }

     requestAnimationFrame(updatePlayerMovement); 
}


// --- Adding World Objects ---
async function addWorldObject() {
    const prompt = assetPromptInput.value.trim();
    if (!prompt) {
        alert('Please enter a description for the object.');
        return;
    }

    addAssetBtn.disabled = true;
    showLoading('Generating world object...');

    try {
        const result = await websim.imageGen({
            prompt: `${prompt}, simple paper cutout style illustration, white background`,
             aspect_ratio: "1:1", 
             width: 256,
             height: 256
        });
        const imageUrl = result.url;

        const placementX = worldOffset + window.innerWidth / 2 + (Math.random() * 300 - 150);

        console.log(`Creating object "${prompt}" at world X: ${placementX}`);
         await room.collection('world_object').create({
            prompt: prompt,
            imageUrl: imageUrl,
            x: placementX,
        });

        assetPromptInput.value = ''; 

    } catch (error) {
        console.error('Error generating or adding world object:', error);
        alert('Failed to add object. Please check console and try again.');
    } finally {
        addAssetBtn.disabled = false; 
        hideLoading();
    }
}

// --- Initialization ---
function initGame() {
     if (gameInitialized) return; 
     console.log("Initializing game...");
     gameInitialized = true;

     controls.style.display = 'flex';

     renderWorld();

     updatePlayerMovement(); 

     window.addEventListener('keydown', handleKeyDown);
     window.addEventListener('keyup', handleKeyUp);
     addAssetBtn.addEventListener('click', addWorldObject);
     assetPromptInput.addEventListener('keyup', (e) => {
         if (e.key === 'Enter') addWorldObject();
     });

     const selfPresence = room.presence[room.clientId];
     if (selfPresence && typeof selfPresence.x === 'number') {
         playerWorldX = selfPresence.x;
     } else {
         playerWorldX = window.innerWidth / 2; 
          if (selfPresence?.characterSet) {
             room.updatePresence({ x: playerWorldX });
         }
     }
     targetWorldOffset = playerWorldX - window.innerWidth / 2;
     worldOffset = targetWorldOffset; 


     console.log("Game initialized. Player world X:", playerWorldX, "Camera Offset:", worldOffset);
}


async function main() {
    showLoading('Connecting to Paper World...');
    try {
        await room.initialize();
        console.log("Websim connection initialized. Client ID:", room.clientId);
        hideLoading();

        room.collection('world_object').subscribe(() => {
            console.log("World objects updated.");
        });

        room.subscribePresence(() => {
             console.log("Presence updated.");
             const selfPresence = room.presence[room.clientId];
             if (gameInitialized && selfPresence && typeof selfPresence.x === 'number' && playerWorldX !== selfPresence.x) {
             }
        });

        const selfPresence = room.presence[room.clientId];

        if (selfPresence && selfPresence.characterSet && selfPresence.characterUrl) {
             console.log("Character found in presence. Skipping creation.");
             characterCreator.style.display = 'none'; 
             playerWorldX = selfPresence.x || window.innerWidth / 2; 
             initGame(); 
        } else {
            console.log("No character found or setup incomplete. Showing character creator.");
            characterCreator.style.display = 'flex';
            generateCharacterBtn.onclick = generateCharacter; 
            confirmCharacterBtn.onclick = confirmCharacter; 
             characterPromptInput.addEventListener('keyup', (e) => {
                 if (e.key === 'Enter') generateCharacter();
             });
        }

    } catch (error) {
        console.error("Initialization failed:", error);
        loadingMessage.textContent = "Connection failed. Please refresh the page.";
         loadingOverlay.style.display = 'flex'; 
    }
}

main();