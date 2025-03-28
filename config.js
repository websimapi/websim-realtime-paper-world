// Configuration settings for the Realtime Paper World

export const PLAYER_SPEED = 5; // Pixels per frame
export const GROUND_Y_PERCENT = 10; // Percentage from the bottom for the ground level
`````` index.html
<!DOCTYPE html>
<html>
<head>
  <title>Realtime Paper World</title>
  <link href="https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap" rel="stylesheet">
  <style>
    body {
      margin: 0;
      overflow: hidden;
      background-color: #f0f0f0;
      font-family: 'Patrick Hand', cursive;
    }
    #game-container {
      position: relative;
      width: 100vw;
      height: 100vh;
      overflow: hidden;
      background-color: #d0e8ff; /* Light blue sky */
      background-image: linear-gradient(to bottom, #d0e8ff 0%, #ffffff 80%);
    }
    .world-object, .player {
      position: absolute;
      bottom: 10%; /* Align to the 'ground' */
      transform: translateX(-50%);
      cursor: pointer;
      transition: filter 0.2s ease, left 0.05s linear; /* Add left transition for smoothness */
    }
    .world-object img, .player img {
      display: block;
      max-height: 150px; /* Adjust size as needed */
      max-width: 150px;
      object-fit: contain;
      filter: drop-shadow(2px 2px 3px rgba(0,0,0,0.3)); /* Paper cutout shadow */
      image-rendering: pixelated; /* Keep pixel art crisp for world objects */
    }
     .player img {
       image-rendering: auto; /* Smoother rendering for player characters */
     }
    .player {
      z-index: 10;
      text-align: center;
    }
    .player .username {
      position: absolute;
      bottom: 100%;
      left: 50%;
      transform: translateX(-50%);
      background-color: rgba(255, 255, 255, 0.8);
      padding: 2px 5px;
      border-radius: 3px;
      font-size: 12px;
      white-space: nowrap;
    }
    #controls {
      position: fixed;
      bottom: 20px;
      left: 20px;
      background: rgba(255, 255, 255, 0.9);
      padding: 15px;
      border-radius: 10px;
      box-shadow: 0 2px 5px rgba(0,0,0,0.2);
      display: flex;
      gap: 10px;
      align-items: center;
      z-index: 100;
    }
    #controls input, #controls button {
      padding: 8px 12px;
      border: 1px solid #ccc;
      border-radius: 5px;
      font-family: 'Patrick Hand', cursive;
      font-size: 16px;
    }
    #controls button {
      cursor: pointer;
      background-color: #4CAF50;
      color: white;
      border: none;
    }
    #controls button:hover {
      background-color: #45a049;
    }
     #loading-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(0, 0, 0, 0.7);
      color: white;
      display: flex;
       flex-direction: column; /* Stack text vertically */
      justify-content: center;
      align-items: center;
      font-size: 24px;
      z-index: 1000;
      display: none; /* Hidden by default */
       text-align: center;
       padding: 20px;
    }
     #loading-overlay p {
        margin: 5px 0;
     }
    #character-creator {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.8);
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        z-index: 999;
        color: white;
        padding: 20px;
        box-sizing: border-box; /* Include padding in size calculation */
    }
    #character-creator h2 {
        margin-bottom: 20px;
    }
     #character-creator input {
        margin-bottom: 10px;
        padding: 10px;
        width: 80%;
        max-width: 400px;
        border-radius: 5px;
        border: none;
        font-family: 'Patrick Hand', cursive;
        font-size: 16px;
    }
    #character-creator button {
        padding: 10px 20px;
        border: none;
        border-radius: 5px;
        background-color: #4CAF50;
        color: white;
        font-family: 'Patrick Hand', cursive;
        font-size: 16px;
        cursor: pointer;
        margin-top: 10px;
    }
    #character-creator button:disabled {
        background-color: #ccc;
        cursor: not-allowed;
    }
    #character-preview {
        margin-top: 20px;
        width: 200px;
        height: 200px;
        border: 1px dashed white;
        background-color: rgba(255, 255, 255, 0.1);
        display: flex;
        justify-content: center;
        align-items: center;
        position: relative; /* Needed for absolute positioning of text */
        overflow: hidden; /* Keep canvas/img within bounds */
    }
    #character-preview img,
    #character-preview canvas {
        max-width: 100%;
        max-height: 100%;
        position: absolute; /* Allow overlap */
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
    }
     #character-preview p {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        margin: 0;
        padding: 10px;
        text-align: center;
        color: #eee;
     }
    #character-preview canvas {
        display: none; /* Hide canvas initially */
    }
  </style>
</head>
<body>
  <div id="game-container">
     <!-- World objects and players will be added here dynamically -->
  </div>

  <div id="controls">
    <input type="text" id="asset-prompt" placeholder="Describe an object to add...">
    <button id="add-asset-btn">Add Object</button>
     <!-- Hide controls initially until game starts -->
     <script>document.getElementById('controls').style.display = 'none';</script>
  </div>

   <div id="character-creator">
        <h2>Create Your Paper Character</h2>
        <input type="text" id="character-prompt" placeholder="Describe your character (e.g., 'happy paper robot')">
        <button id="generate-character-btn">Generate</button>
        <div id="character-preview">
             <canvas id="character-canvas"></canvas>
             <img id="character-img" src="" alt="Character Preview" style="display: none;"> <!-- Hide img initially -->
             <p>Enter a description and click Generate</p>
        </div>
         <button id="confirm-character-btn" disabled>Confirm Character</button>
    </div>

   <div id="loading-overlay">
    <p id="loading-message">Loading...</p>
  </div>

  <script type="importmap">
    {
      "imports": {
        "config": "./config.js"
      }
    }
  </script>
   <!-- React and Babel for potential future use or simpler state management if needed, but currently unused by script.js -->
   <!-- <script src="https://unpkg.com/react@18/umd/react.development.js"></script> -->
   <!-- <script src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script> -->
   <!-- <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script> -->
  <script type="module" src="script.js"></script>
</body>
</html>

// Configuration settings for the Realtime Paper World

export const PLAYER_SPEED = 4; // Pixels moved per frame when holding key
export const GROUND_Y_PERCENT = 10; // Percentage from the bottom for the ground level

