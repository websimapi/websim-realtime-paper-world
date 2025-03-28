import { PLAYER_SPEED, GROUND_Y_PERCENT } from 'config';

// --- Global Variables ---
const gameContainer = document.getElementById('game-container');
const controls = document.getElementById('controls');
const assetPromptInput = document.getElementById('asset-prompt');
const addAssetBtn = document.getElementById('add-asset-btn');
const loadingOverlay = document.getElementById('loading-overlay');
const characterCreator = document.getElementById('character-creator');
const characterPromptInput = document.getElementById('character-prompt');
const generateCharacterBtn = document.getElementById('generate-character-btn');
const characterPreview = document.getElementById('character-preview');
const characterImg = document.getElementById('character-img');
const characterCanvas = document.getElementById('character-canvas');
const confirmCharacterBtn = document.getElementById('confirm-character-btn');
const characterPreviewText = characterPreview.querySelector('p');

const room = new WebsimSocket();
let worldOffset = 0; // Represents the camera's scroll position
let playerPosition = { x: window.innerWidth / 2 }; // Player's position relative to the world origin
let targetWorldOffset = 0;
let generatedCharacterUrl = null;
let processedCharacterUrl = null; // Will hold the URL after background removal


// --- Utility Functions ---
function showLoading(message = 'Loading...') {
  loadingOverlay.textContent = message;
  loadingOverlay.style.display = 'flex';
}

function hideLoading() {
  loadingOverlay.style.display = 'none';
}

// --- Background Removal Logic ---
// Basic edge detection and flood fill removal (simplified)
// Note: This is a very basic implementation and might not work perfectly for all images.
// A more robust solution would likely require a dedicated library or more complex CV algorithms.
async function removeWhiteBackground(imageUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "Anonymous"; // Required for canvas operations on cross-origin images
        img.onload = () => {
            const canvas = characterCanvas; // Use the dedicated canvas
            const ctx = canvas.getContext('2d', { willReadFrequently: true }); // willReadFrequently for performance
            canvas.width = img.width;
            canvas.height = img.height;
            ctx.drawImage(img, 0, 0);

            try {
                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const data = imageData.data;
                const tolerance = 30; // Adjust tolerance for 'whiteness'

                // Simple flood fill from corners assuming background touches edges
                const queue = [
                    [0, 0], [canvas.width - 1, 0], [0, canvas.height - 1], [canvas.width - 1, canvas.height - 1]
                ];
                const visited = new Set();

                function isWhite(x, y) {
                    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) return false;
                    const index = (y * canvas.width + x) * 4;
                    return data[index] > 255 - tolerance && data[index + 1] > 255 - tolerance && data[index + 2] > 255 - tolerance;
                }

                while (queue.length > 0) {
                    const [x, y] = queue.shift();
                    const key = `${x},${y}`;

                    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height || visited.has(key) || !isWhite(x,y)) {
                        continue;
                    }

                    visited.add(key);
                    const index = (y * canvas.width + x) * 4;
                    data[index + 3] = 0; // Make transparent

                    // Add neighbors
                    queue.push([x + 1, y]);
                    queue.push([x - 1, y]);
                    queue.push([x, y + 1]);
                    queue.push([x, y - 1]);
                }


                ctx.putImageData(imageData, 0, 0);
                canvas.style.display = 'block'; // Show canvas
                characterImg.style.display = 'none'; // Hide original image
                resolve(canvas.toDataURL()); // Get data URL of the processed image
            } catch (error) {
                console.error("Error processing image:", error);
                 // If processing fails, just use the original URL
                characterImg.style.display = 'block';
                canvas.style.display = 'none';
                resolve(imageUrl);
               // reject(error); // Or reject if preferred
            }
        };
        img.onerror = (err) => {
            console.error("Error loading image for background removal:", err);
             characterImg.style.display = 'block';
             canvas.style.display = 'none';
             resolve(imageUrl); // Use original on error
            //reject(err);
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
     characterImg.src = ''; // Clear previous image
     characterImg.style.display = 'none';
     canvas.style.display = 'none';
     showLoading('Generating character...');

    try {
        const result = await websim.imageGen({
            prompt: `${prompt}, paper cutout style, simple, white background`,
            aspect_ratio: "1:1", // Ensure square aspect ratio
        });
        generatedCharacterUrl = result.url;
        characterImg.src = generatedCharacterUrl;
        characterPreviewText.textContent = 'Processing...';
        characterImg.style.display = 'block'; // Show the generated image first

        // Process the image to remove the background
        processedCharacterUrl = await removeWhiteBackground(generatedCharacterUrl);
        // The removeWhiteBackground function now handles displaying the canvas or original image

        characterPreviewText.textContent = ''; // Clear text
        confirmCharacterBtn.disabled = false;

    } catch (error) {
        console.error('Error generating character image:', error);
        alert('Failed to generate character. Please try again.');
         characterPreviewText.textContent = 'Generation failed. Try again.';
         characterImg.src = '';
         characterImg.style.display = 'none';
         canvas.style.display = 'none';
    } finally {
        generateCharacterBtn.disabled = false;
        hideLoading();
    }
}


async function confirmCharacter() {
    if (!processedCharacterUrl) return;

     showLoading('Saving character...');
    try {
        // Upload the processed image (Data URL)
        // Convert data URL to Blob first
        const fetchRes = await fetch(processedCharacterUrl);
        const blob = await fetchRes.blob();
        const file = new File([blob], "character.png", { type: "image/png" });

        const uploadedUrl = await websim.upload(file); // Upload the processed image

        // Update player presence with the final character URL
        await room.updatePresence({
             ...room.presence[room.clientId], // Keep existing presence data
             characterUrl: uploadedUrl, // Use the uploaded URL
             x: playerPosition.x, // Initial position
             characterSet: true
         });

        characterCreator.style.display = 'none'; // Hide character creator
        initGame(); // Start the main game loop and event listeners

    } catch (error) {
        console.error("Error confirming character:", error);
        alert("Failed to save character. Please try again.");
    } finally {
        hideLoading();
    }
}


// --- Game World Rendering ---
function renderWorld() {
    // Smoothly interpolate worldOffset towards targetWorldOffset
    worldOffset += (targetWorldOffset - worldOffset) * 0.1;

    // Update world objects
    const worldObjects = room.collection('world_object').getList();
    const existingObjectIds = new Set();

    worldObjects.forEach(obj => {
        existingObjectIds.add(obj.id);
        let element = document.getElementById(`obj-${obj.id}`);
        if (!element) {
            element = document.createElement('div');
            element.id = `obj-${obj.id}`;
            element.classList.add('world-object');
            const img = document.createElement('img');
            img.src = obj.imageUrl;
            img.alt = obj.prompt;
            element.appendChild(img);
            gameContainer.appendChild(element);
             // Add simple hover effect
             img.addEventListener('mouseenter', () => img.style.filter = 'drop-shadow(2px 2px 3px rgba(0,0,0,0.3)) brightness(1.1)');
             img.addEventListener('mouseleave', () => img.style.filter = 'drop-shadow(2px 2px 3px rgba(0,0,0,0.3))');
        }
        // Calculate screen position based on world offset
        const screenX = obj.x - worldOffset;
        element.style.left = `${screenX}px`;
         element.style.bottom = `${GROUND_Y_PERCENT}%`;
    });

     // Remove objects that no longer exist in the database
     document.querySelectorAll('.world-object').forEach(element => {
        const id = element.id.split('-')[1];
        if (!existingObjectIds.has(id)) {
            element.remove();
        }
    });

    // Update players
    const presence = room.presence;
    const existingPlayerIds = new Set();

    for (const clientId in presence) {
         const playerData = presence[clientId];
         const peerInfo = room.peers[clientId]; // Get username/avatar info

        // Only render players who have set their character
        if (!playerData || !playerData.characterSet || !peerInfo) {
            // Clean up player element if they disconnect or haven't set character
             let element = document.getElementById(`player-${clientId}`);
             if (element) {
                 element.remove();
             }
             continue; // Skip rendering this player
         }

         existingPlayerIds.add(clientId);

        let element = document.getElementById(`player-${clientId}`);
        if (!element) {
            element = document.createElement('div');
            element.id = `player-${clientId}`;
            element.classList.add('player');

            const img = document.createElement('img');
            img.alt = peerInfo.username;
             img.style.imageRendering = 'auto'; // Let browser decide for player characters

            const usernameSpan = document.createElement('span');
            usernameSpan.classList.add('username');
            usernameSpan.textContent = peerInfo.username;

            element.appendChild(img);
            element.appendChild(usernameSpan);
            gameContainer.appendChild(element);
        }

        // Update image if it changed (or on creation)
        const imgElement = element.querySelector('img');
        if (imgElement.src !== playerData.characterUrl) {
             imgElement.src = playerData.characterUrl;
        }


        // Calculate screen position
        const screenX = playerData.x - worldOffset;
        element.style.left = `${screenX}px`;
         element.style.bottom = `${GROUND_Y_PERCENT}%`; // Align player to ground

          // Update username (in case it changes, though unlikely)
        element.querySelector('.username').textContent = peerInfo.username;
    }

     // Remove players who are no longer present
    document.querySelectorAll('.player').forEach(element => {
        const id = element.id.split('-')[1];
        if (!existingPlayerIds.has(id)) {
            element.remove();
        }
    });


    requestAnimationFrame(renderWorld);
}

// --- Player Movement ---
const keysPressed = {};

function handleKeyDown(event) {
    keysPressed[event.key.toLowerCase()] = true;
}

function handleKeyUp(event) {
    keysPressed[event.key.toLowerCase()] = false;
}

function updatePlayerPosition() {
    let moved = false;
    const currentX = playerPosition.x;
    let newX = currentX;

    if (keysPressed['a'] || keysPressed['arrowleft']) {
        newX -= PLAYER_SPEED;
        moved = true;
    }
    if (keysPressed['d'] || keysPressed['arrowright']) {
        newX += PLAYER_SPEED;
        moved = true;
    }

    if (moved) {
        playerPosition.x = newX;
         // Center camera on the player smoothly
         targetWorldOffset = playerPosition.x - window.innerWidth / 2;

        // Update presence immediately for responsiveness locally,
        // then send throttled update to server
        const playerElement = document.getElementById(`player-${room.clientId}`);
        if (playerElement) {
             const screenX = playerPosition.x - worldOffset;
             playerElement.style.left = `${screenX}px`;
        }

        // Throttle network updates
        if (!updatePlayerPosition.throttled) {
            updatePlayerPosition.throttled = true;
            setTimeout(() => {
                 room.updatePresence({ x: playerPosition.x });
                updatePlayerPosition.throttled = false;
            }, 50); // Send update every 50ms if moving
        }
    }

    requestAnimationFrame(updatePlayerPosition);
}


// --- Adding World Objects ---
async function addWorldObject() {
    const prompt = assetPromptInput.value.trim();
    if (!prompt) {
        alert('Please enter a description for the object.');
        return;
    }

    addAssetBtn.disabled = true;
    showLoading('Generating object...');

    try {
        const result = await websim.imageGen({
            prompt: `${prompt}, paper cutout style, simple illustration`,
            aspect_ratio: "1:1", // Or let user choose? For now, square.
        });
        const imageUrl = result.url;

        // Place the object near the player's current view center
        const worldX = worldOffset + window.innerWidth / 2 + (Math.random() * 200 - 100); // Add some randomness


         await room.collection('world_object').create({
            prompt: prompt,
            imageUrl: imageUrl,
            x: worldX,
            // y position is implicitly GROUND_Y_PERCENT via CSS
        });

        assetPromptInput.value = ''; // Clear input

    } catch (error) {
        console.error('Error generating or adding object:', error);
        alert('Failed to add object. Please try again.');
    } finally {
        addAssetBtn.disabled = false;
        hideLoading();
    }
}

// --- Initialization ---
async function initGame() {
     // Start rendering loop
    renderWorld();

    // Start player movement loop
    updatePlayerPosition();

     // Add event listeners only after character is confirmed
     window.addEventListener('keydown', handleKeyDown);
     window.addEventListener('keyup', handleKeyUp);
     addAssetBtn.addEventListener('click', addWorldObject);

     // Subscribe to world object changes
     room.collection('world_object').subscribe(() => {
        // The render loop will pick up the changes via getList()
     });

    // Subscribe to presence changes (for other players)
    room.subscribePresence(() => {
         // The render loop will pick up the changes via room.presence
    });

     // Set initial player position from presence if available
     const selfPresence = room.presence[room.clientId];
     if (selfPresence && typeof selfPresence.x === 'number') {
         playerPosition.x = selfPresence.x;
         // Set initial camera position
         targetWorldOffset = playerPosition.x - window.innerWidth / 2;
         worldOffset = targetWorldOffset; // Snap camera instantly on load
     } else {
         // Default position if not set
         playerPosition.x = window.innerWidth / 2;
         targetWorldOffset = 0;
         worldOffset = 0;
         // Update presence with initial position if needed
          if (selfPresence?.characterSet) { // Only update if character is set
             room.updatePresence({ x: playerPosition.x });
         }
     }
}


async function main() {
    showLoading('Connecting...');
    try {
        await room.initialize();
        hideLoading();

        // Check if character is already set
        const selfPresence = room.presence[room.clientId];
        if (selfPresence && selfPresence.characterSet && selfPresence.characterUrl) {
             characterCreator.style.display = 'none'; // Hide creator
             playerPosition.x = selfPresence.x || window.innerWidth / 2; // Use saved position or default
             initGame(); // Start game directly
        } else {
            // Show character creator
            characterCreator.style.display = 'flex';
            generateCharacterBtn.addEventListener('click', generateCharacter);
            confirmCharacterBtn.addEventListener('click', confirmCharacter);
             characterPromptInput.addEventListener('keyup', (e) => {
                 if (e.key === 'Enter') generateCharacter();
             });
        }

    } catch (error) {
        console.error("Initialization failed:", error);
        loadingOverlay.textContent = "Connection failed. Please refresh.";
        // Keep loading overlay visible on error
    }
}

main();

import { PLAYER_SPEED, GROUND_Y_PERCENT } from 'config';

// --- Global Variables ---
const gameContainer = document.getElementById('game-container');
const controls = document.getElementById('controls');
const assetPromptInput = document.getElementById('asset-prompt');
const addAssetBtn = document.getElementById('add-asset-btn');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingMessage = document.getElementById('loading-message'); // Get the specific message element
const characterCreator = document.getElementById('character-creator');
const characterPromptInput = document.getElementById('character-prompt');
const generateCharacterBtn = document.getElementById('generate-character-btn');
const characterPreview = document.getElementById('character-preview');
const characterImg = document.getElementById('character-img');
const characterCanvas = document.getElementById('character-canvas');
const confirmCharacterBtn = document.getElementById('confirm-character-btn');
const characterPreviewText = characterPreview.querySelector('p');

const room = new WebsimSocket();
let worldOffset = 0; // Represents the camera's scroll position relative to the world origin (0)
let playerWorldX = window.innerWidth / 2; // Player's position in world coordinates
let targetWorldOffset = 0; // Target camera scroll position
let generatedCharacterUrl = null;
let processedCharacterDataUrl = null; // Will hold the Data URL after background removal
let gameInitialized = false; // Flag to prevent multiple initializations
let animationFrameId = null; // To control the animation loop
let playerUpdateTimeout = null; // For throttling presence updates


// --- Utility Functions ---
function showLoading(message = 'Loading...') {
  loadingMessage.textContent = message;
  loadingOverlay.style.display = 'flex';
}

function hideLoading() {
  loadingOverlay.style.display = 'none';
}

// --- Background Removal Logic ---
// More robust flood fill approach
async function removeWhiteBackground(imageUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "Anonymous"; // Crucial for canvas security with external images
        img.onload = () => {
            const canvas = characterCanvas;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const targetWidth = Math.min(img.width, 200); // Limit canvas size for performance
            const targetHeight = (img.height / img.width) * targetWidth;
            canvas.width = targetWidth;
            canvas.height = targetHeight;

            console.log("Drawing image to canvas:", img.width, img.height, "->", canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            try {
                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const data = imageData.data;
                const tolerance = 40; // Increased tolerance for near-white colors
                const visited = new Uint8Array(canvas.width * canvas.height); // More memory efficient for visited check

                // Flood fill from corners
                 const queue = [
                    [0, 0], [canvas.width - 1, 0], [0, canvas.height - 1], [canvas.width - 1, canvas.height - 1]
                 ];

                 function getPixelIndex(x, y) {
                     return (y * canvas.width + x);
                 }

                function isNearWhite(x, y) {
                    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) return false;
                    const index = getPixelIndex(x, y) * 4;
                    // Check if predominantly white/light grey
                    return data[index] > 255 - tolerance &&
                           data[index + 1] > 255 - tolerance &&
                           data[index + 2] > 255 - tolerance;
                 }

                 let count = 0;
                 const maxIterations = canvas.width * canvas.height * 5; // Safety break

                while (queue.length > 0 && count++ < maxIterations) {
                    const [x, y] = queue.shift();

                    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) {
                         continue; // Out of bounds
                    }

                    const pixelIndex = getPixelIndex(x,y);
                     if (visited[pixelIndex] || !isNearWhite(x, y)) {
                        continue; // Already visited or not white enough
                    }

                    visited[pixelIndex] = 1; // Mark as visited
                    data[pixelIndex * 4 + 3] = 0; // Make transparent

                    // Add neighbors to the queue
                    queue.push([x + 1, y]);
                    queue.push([x - 1, y]);
                    queue.push([x, y + 1]);
                    queue.push([x, y - 1]);
                }

                 if (count >= maxIterations) {
                     console.warn("Flood fill reached max iterations, might be incomplete.");
                 }

                ctx.putImageData(imageData, 0, 0);
                console.log("Background removal finished, showing canvas.");
                canvas.style.display = 'block'; // Show canvas
                characterImg.style.display = 'none'; // Hide original image placeholder
                resolve(canvas.toDataURL('image/png')); // Get data URL of the processed image
            } catch (error) {
                console.error("Error processing image in canvas:", error);
                // Fallback: Show original image if processing fails
                characterImg.src = imageUrl; // Make sure the original is set
                characterImg.style.display = 'block';
                canvas.style.display = 'none';
                resolve(imageUrl); // Resolve with the original URL as a fallback
            }
        };
        img.onerror = (err) => {
            console.error("Error loading image for background removal:", err);
             characterPreviewText.textContent = "Error loading image.";
             characterImg.style.display = 'none'; // Hide placeholder on error
             canvas.style.display = 'none';
             reject(err); // Reject the promise on load error
        };
        console.log("Setting image src for background removal:", imageUrl);
        img.src = imageUrl; // Start loading the image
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
    characterImg.src = ''; // Clear previous image src
    characterImg.style.display = 'none'; // Hide img element
    characterCanvas.style.display = 'none'; // Hide canvas element
    showLoading('Generating character image...');

    try {
        const result = await websim.imageGen({
             prompt: `${prompt}, simple paper cutout style character, white background, high contrast edges`,
             aspect_ratio: "1:1",
             width: 256, // Request smaller image for faster processing
             height: 256
        });
        generatedCharacterUrl = result.url;
        console.log("Character generated:", generatedCharacterUrl);
        characterPreviewText.textContent = 'Removing background...';
         showLoading('Processing character image...'); // Update loading message

        // Process the image to remove the background
         processedCharacterDataUrl = await removeWhiteBackground(generatedCharacterUrl);
         console.log("Background removal complete.");
        // removeWhiteBackground handles showing the canvas/image

        characterPreviewText.textContent = ''; // Clear prompt text after success
        confirmCharacterBtn.disabled = false;

    } catch (error) {
        console.error('Error during character generation or processing:', error);
        alert('Failed to create character. Please check the console and try again.');
        characterPreviewText.textContent = 'Creation failed. Try again.';
        characterImg.src = '';
        characterImg.style.display = 'none';
        characterCanvas.style.display = 'none';
        processedCharacterDataUrl = null; // Reset processed data on error
    } finally {
        generateCharacterBtn.disabled = false; // Re-enable button regardless of outcome
        hideLoading();
    }
}


async function confirmCharacter() {
     if (!processedCharacterDataUrl) {
         console.error("Cannot confirm character: No processed character data available.");
         alert("Character processing incomplete. Please generate again.");
         return;
     }

    confirmCharacterBtn.disabled = true; // Disable while saving
     showLoading('Saving character...');
    try {
        // --- Upload the processed image (Data URL) ---
        console.log("Converting Data URL to Blob...");
        const fetchRes = await fetch(processedCharacterDataUrl);
        const blob = await fetchRes.blob();
        // Use username in filename for better organization (optional)
        const username = room.peers[room.clientId]?.username || 'user';
        const filename = `character-${username}-${Date.now()}.png`;
        const file = new File([blob], filename, { type: "image/png" });
        console.log("Uploading processed character image...");
        const uploadedUrl = await websim.upload(file); // Upload the processed image
        console.log("Character image uploaded:", uploadedUrl);

        // --- Update player presence ---
        const initialX = playerWorldX; // Use current world X if game already running, else default
        await room.updatePresence({
             // Don't spread existing presence - it might be stale.
             // Let Websim handle merging, just send what's new/changed.
             characterUrl: uploadedUrl, // Use the cloud URL
             x: initialX, // Set initial world position
             characterSet: true // Mark character as finalized
         });
        console.log("Presence updated with character URL and position.");

        characterCreator.style.display = 'none'; // Hide character creator UI
        if (!gameInitialized) {
             initGame(); // Start the main game loop and event listeners
        } else {
             // If game was already running (e.g., re-creating character), ensure controls are visible
             controls.style.display = 'flex';
        }

    } catch (error) {
        console.error("Error confirming/saving character:", error);
        alert("Failed to save character. Please check the console and try again.");
        confirmCharacterBtn.disabled = false; // Re-enable button on failure
    } finally {
        hideLoading();
    }
}


// --- Game World Rendering ---
function renderWorld() {
    // Smoothly interpolate worldOffset towards targetWorldOffset
    worldOffset += (targetWorldOffset - worldOffset) * 0.1;

    // --- Update world objects ---
     // Use getList for simplicity, though could optimize with subscriptions if needed
    const worldObjects = room.collection('world_object').getList();
    const displayedObjectElements = gameContainer.querySelectorAll('.world-object');
    const currentObjectIds = new Set(worldObjects.map(obj => obj.id));
    const displayedObjectIds = new Set();

    // Update existing and add new objects
    worldObjects.forEach(obj => {
        const elementId = `obj-${obj.id}`;
        let element = document.getElementById(elementId);
        if (!element) {
            element = document.createElement('div');
            element.id = elementId;
            element.classList.add('world-object');
            const img = document.createElement('img');
             img.onload = () => { // Prevent jumping by setting pos after load
                 const screenX = obj.x - worldOffset;
                 element.style.left = `${screenX}px`;
                 element.style.bottom = `${GROUND_Y_PERCENT}%`;
             };
             img.onerror = () => { // Handle image load errors gracefully
                console.error(`Failed to load image for object ${obj.id}: ${obj.imageUrl}`);
                element.remove(); // Remove the element if the image fails
            };
            img.src = obj.imageUrl;
            img.alt = obj.prompt;
            element.appendChild(img);
            gameContainer.appendChild(element);

             // Simple hover effect
             img.addEventListener('mouseenter', () => img.style.filter = 'drop-shadow(2px 2px 3px rgba(0,0,0,0.3)) brightness(1.1)');
             img.addEventListener('mouseleave', () => img.style.filter = 'drop-shadow(2px 2px 3px rgba(0,0,0,0.3))');
        } else {
             // Only update position if element already exists
            const screenX = obj.x - worldOffset;
            element.style.left = `${screenX}px`;
             // Ensure bottom is set (might be needed if styles change)
             element.style.bottom = `${GROUND_Y_PERCENT}%`;
        }
        displayedObjectIds.add(obj.id); // Mark this ID as currently displayed/updated
    });

     // Remove objects that are no longer in the database collection
    displayedObjectElements.forEach(element => {
        const id = element.id.split('-')[1];
        if (!currentObjectIds.has(id)) {
            element.remove();
        }
    });

    // --- Update players ---
    const presence = room.presence; // Get current presence state
    const peers = room.peers; // Get current peer info
    const displayedPlayerElements = gameContainer.querySelectorAll('.player');
    const currentPlayerClientIds = new Set(Object.keys(presence));
    const displayedPlayerClientIds = new Set();


    for (const clientId in presence) {
         const playerData = presence[clientId];
         const peerInfo = peers[clientId];

        // Ensure player has necessary data to be rendered
        if (!playerData || !playerData.characterSet || !playerData.characterUrl || !peerInfo) {
             // Clean up element if player data becomes invalid or they leave
             const element = document.getElementById(`player-${clientId}`);
             if (element) element.remove();
             continue; // Skip rendering this player
         }

        const elementId = `player-${clientId}`;
        let element = document.getElementById(elementId);

        if (!element) {
            element = document.createElement('div');
            element.id = elementId;
            element.classList.add('player');

            const img = document.createElement('img');
            img.alt = peerInfo.username;
             img.onerror = () => { // Handle image load errors
                 console.error(`Failed to load character image for ${peerInfo.username}: ${playerData.characterUrl}`);
                 // Optionally display a placeholder or remove the element
                 img.alt = `${peerInfo.username} (Image failed)`;
                 // element.remove();
             };

            const usernameSpan = document.createElement('span');
            usernameSpan.classList.add('username');

            element.appendChild(img);
            element.appendChild(usernameSpan);
            gameContainer.appendChild(element);
        }

         // Update image source if it has changed
         const imgElement = element.querySelector('img');
         if (imgElement.src !== playerData.characterUrl) {
             imgElement.src = playerData.characterUrl;
         }

         // Update username (in case it changes, though unlikely)
         element.querySelector('.username').textContent = peerInfo.username;

        // Calculate screen position based on player's world X and current camera offset
         const playerScreenX = playerData.x - worldOffset;
         element.style.left = `${playerScreenX}px`;
         element.style.bottom = `${GROUND_Y_PERCENT}%`;

         displayedPlayerClientIds.add(clientId); // Mark this client ID as displayed/updated
    }

     // Remove player elements for clients who are no longer present
    displayedPlayerElements.forEach(element => {
        const clientId = element.id.split('-')[1];
        // Check against peers list as presence might linger briefly after disconnect
        if (!peers[clientId]) {
            element.remove();
        }
    });

    // Continue the animation loop
    animationFrameId = requestAnimationFrame(renderWorld);
}

// --- Player Movement ---
const keysPressed = {};

function handleKeyDown(event) {
     // Ignore inputs if focus is on text fields
     if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') {
         return;
     }
    keysPressed[event.key.toLowerCase()] = true;
}

function handleKeyUp(event) {
    keysPressed[event.key.toLowerCase()] = false;
}

function updatePlayerMovement() {
    if (!gameInitialized) return; // Don't run if game hasn't started

    let dx = 0; // Change in x

    if (keysPressed['a'] || keysPressed['arrowleft']) {
        dx -= PLAYER_SPEED;
    }
    if (keysPressed['d'] || keysPressed['arrowright']) {
        dx += PLAYER_SPEED;
    }

    if (dx !== 0) {
        playerWorldX += dx; // Update player's position in the world

         // Center camera on the player smoothly by adjusting the target offset
         targetWorldOffset = playerWorldX - window.innerWidth / 2;

        // Throttle network updates for position
        if (!playerUpdateTimeout) {
            room.updatePresence({ x: playerWorldX }); // Send update immediately for responsiveness perception
            playerUpdateTimeout = setTimeout(() => {
                 // room.updatePresence({ x: playerWorldX }); // Optional: send another update after delay
                playerUpdateTimeout = null; // Clear timeout ID
            }, 100); // Send updates max every 100ms while moving
        }
    }

     // Continue the movement check loop
     requestAnimationFrame(updatePlayerMovement); // Use rAF for smooth movement checks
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
             aspect_ratio: "1:1", // Keep it square for consistency
             width: 256,
             height: 256
        });
        const imageUrl = result.url;

        // Place the object relative to the player's current view
        // Add randomness to prevent exact stacking
        const placementX = worldOffset + window.innerWidth / 2 + (Math.random() * 300 - 150);

        console.log(`Creating object "${prompt}" at world X: ${placementX}`);
         await room.collection('world_object').create({
            prompt: prompt,
            imageUrl: imageUrl,
            x: placementX,
            // y position is implicitly handled by CSS (GROUND_Y_PERCENT)
        });

        assetPromptInput.value = ''; // Clear input field

    } catch (error) {
        console.error('Error generating or adding world object:', error);
        alert('Failed to add object. Please check console and try again.');
    } finally {
        addAssetBtn.disabled = false; // Re-enable button
        hideLoading();
    }
}

// --- Initialization ---
function initGame() {
     if (gameInitialized) return; // Prevent double initialization
     console.log("Initializing game...");
     gameInitialized = true;

     // Make controls visible
     controls.style.display = 'flex';

     // Start rendering loop
    if (animationFrameId) cancelAnimationFrame(animationFrameId); // Clear previous loop if any
    renderWorld();

    // Start player movement check loop
     updatePlayerMovement(); // Start the movement loop

     // Add event listeners for movement and object creation
     window.addEventListener('keydown', handleKeyDown);
     window.addEventListener('keyup', handleKeyUp);
     addAssetBtn.addEventListener('click', addWorldObject);
     assetPromptInput.addEventListener('keyup', (e) => {
         if (e.key === 'Enter') addWorldObject();
     });

     // Subscribe to world object changes - renderWorld uses getList()
     const unsubscribeObjects = room.collection('world_object').subscribe(() => {
        // No action needed here, renderWorld handles updates
        // console.log("World objects updated.");
     });

    // Subscribe to presence changes - renderWorld uses room.presence
     const unsubscribePresence = room.subscribePresence(() => {
         // Update local player position if received from network (e.g., on initial load)
         const selfPresence = room.presence[room.clientId];
         if (selfPresence && typeof selfPresence.x === 'number' && !keysPressed['a'] && !keysPressed['arrowleft'] && !keysPressed['d'] && !keysPressed['arrowright']) {
            // Only update if not currently moving locally to avoid conflicts
            // playerWorldX = selfPresence.x;
             // targetWorldOffset = playerWorldX - window.innerWidth / 2;
             // worldOffset = targetWorldOffset; // Snap camera instantly on initial load or major sync
         }
        // console.log("Presence updated.");
     });

     // Get initial position from presence or set default
     const selfPresence = room.presence[room.clientId];
     if (selfPresence && typeof selfPresence.x === 'number') {
         playerWorldX = selfPresence.x;
     } else {
         playerWorldX = window.innerWidth / 2; // Default starting position if not set
          // Update presence if character is set but position wasn't
         if (selfPresence?.characterSet) {
             room.updatePresence({ x: playerWorldX });
         }
     }
     // Set initial camera position based on player's starting world X
     targetWorldOffset = playerWorldX - window.innerWidth / 2;
     worldOffset = targetWorldOffset; // Snap camera instantly on load


     console.log("Game initialized. Player world X:", playerWorldX, "Camera Offset:", worldOffset);

     // Optional: Store unsubscribe functions if needed for cleanup later
     // window.unsubscribeGame = () => { unsubscribeObjects(); unsubscribePresence(); };
}


async function main() {
    showLoading('Connecting to Paper World...');
    try {
        await room.initialize();
        console.log("Websim connection initialized. Client ID:", room.clientId);
        hideLoading();

        // Check if character is already set in presence data
        const selfPresence = room.presence[room.clientId];

        if (selfPresence && selfPresence.characterSet && selfPresence.characterUrl) {
             console.log("Character found in presence. Skipping creation.");
             characterCreator.style.display = 'none'; // Hide creator
             playerWorldX = selfPresence.x || window.innerWidth / 2; // Use saved position or default
             initGame(); // Start game directly
        } else {
            console.log("No character found or setup incomplete. Showing character creator.");
            // Show character creator UI
            characterCreator.style.display = 'flex';
            // Ensure event listeners are added only once
            generateCharacterBtn.onclick = generateCharacter; // Use onclick to replace previous if any
            confirmCharacterBtn.onclick = confirmCharacter; // Use onclick to replace previous if any
             characterPromptInput.addEventListener('keyup', (e) => {
                 if (e.key === 'Enter') generateCharacter();
             });
        }

    } catch (error) {
        console.error("Initialization failed:", error);
        loadingMessage.textContent = "Connection failed. Please refresh the page.";
         loadingOverlay.style.display = 'flex'; // Ensure loading overlay stays visible on error
    }
}

// --- Start the application ---
main();

