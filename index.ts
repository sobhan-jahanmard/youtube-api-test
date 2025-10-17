import "dotenv/config";
import express from "express";
import fs from "fs";
import { google } from "googleapis";
import multer from "multer";

const CLIENT_ID = process.env.YT_CLIENT_ID;
const CLIENT_SECRET = process.env.YT_CLIENT_SECRET;
const REDIRECT_URI =
  process.env.YT_REDIRECT_URI || "http://localhost:3000/oauth2callback";
const API_KEY = process.env.YT_API_KEY;
const useApiKey = process.env.USE_API_KEY === "true"; // Set to "true" to use API key instead of OAuth
const TOKEN_STORE = "./youtube_tokens.json"; // replace with DB in production
const upload = multer({
  dest: "uploads/",
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB limit for video
  },
});

const oauth2Client = new google.auth.OAuth2(
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI
);
const SCOPES = [
  "https://www.googleapis.com/auth/youtubepartner",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Error handling middleware for multer
app.use((error: any, req: any, res: any, next: any) => {
  if (error instanceof multer.MulterError) {
    console.error("Multer error:", error);
    return res.status(400).send(`File upload error: ${error.message}`);
  }
  next(error);
});

// Helper: save tokens (replace with real DB)
function saveTokens(userId: string, tokens: any) {
  // Minimal example: single app owner token. For multi-user, key by userId.
  fs.writeFileSync(TOKEN_STORE, JSON.stringify({ userId, tokens }, null, 2));
}
function loadTokens() {
  if (!fs.existsSync(TOKEN_STORE)) return null;
  return JSON.parse(fs.readFileSync(TOKEN_STORE, "utf8"));
}

// Helper: fetch and log all playlists for the authenticated account
async function fetchAndLogPlaylists() {
  const stored = loadTokens();
  if (!stored || !stored.tokens) {
    console.log("❌ No tokens found. Run /auth first to authenticate.");
    return;
  }

  try {
    oauth2Client.setCredentials(stored.tokens);
    const youtube = google.youtube({ version: "v3", auth: oauth2Client });

    console.log("📋 Fetching playlists...");

    // Get channel info to get the channel ID
    const channelResponse = await youtube.channels.list({
      part: ["contentDetails"],
      mine: true,
    });

    if (
      !channelResponse.data.items ||
      channelResponse.data.items.length === 0
    ) {
      console.log("❌ No channel found for this account.");
      return;
    }

    const channelId = channelResponse.data.items[0].id;
    console.log(`📺 Channel ID: ${channelId}`);

    // Fetch playlists
    const playlistsResponse = await youtube.playlists.list({
      part: ["snippet", "contentDetails"],
      channelId: channelId,
      maxResults: 50, // YouTube API limit
    });

    const playlists = playlistsResponse.data.items || [];

    if (playlists.length === 0) {
      console.log("📭 No playlists found for this account.");
      return;
    }

    console.log(`\n🎵 Found ${playlists.length} playlist(s):`);
    console.log("=".repeat(80));

    playlists.forEach((playlist, index) => {
      const snippet = playlist.snippet;
      const contentDetails = playlist.contentDetails;

      console.log(`\n${index + 1}. ${snippet?.title || "Untitled Playlist"}`);
      console.log(`   ID: ${playlist.id}`);
      console.log(
        `   Description: ${snippet?.description || "No description"}`
      );
      console.log(`   Video Count: ${contentDetails?.itemCount || 0}`);
      console.log(`   Privacy: ${snippet?.privacyStatus || "Unknown"}`);
      console.log(
        `   Created: ${
          snippet?.publishedAt
            ? new Date(snippet.publishedAt).toLocaleDateString()
            : "Unknown"
        }`
      );

      if (snippet?.thumbnails?.default?.url) {
        console.log(`   Thumbnail: ${snippet.thumbnails.default.url}`);
      }
    });

    console.log("\n" + "=".repeat(80));
    console.log(
      "💡 Use the playlist IDs above in your upload requests with the 'playlistId' parameter."
    );
  } catch (error) {
    console.error("❌ Error fetching playlists:", error);
  }
}

// 1) Start OAuth flow (user clicks a link to this)
app.get("/auth", (req, res) => {
  // If you are the app owner and need a refresh token always: add prompt: "consent".
  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
  });
  res.redirect(url); // redirect user to Google consent screen
});

// 2) OAuth2 callback — Google redirects here with ?code=...
app.get("/oauth2callback", async (req, res) => {
  const code = req.query.code as string;
  if (!code) return res.status(400).send("Missing code");
  try {
    const { tokens } = await oauth2Client.getToken(code);
    // tokens: { access_token, refresh_token, scope, token_type, expiry_date }
    // Persist tokens securely; associate with the user (here we use a single owner)
    saveTokens("owner", tokens);
    res.send("Authorization successful — you can close this tab.");
  } catch (err) {
    console.error("Error exchanging code:", err);
    res.status(500).send("Authentication failed");
  }
});

// 3) Endpoint to fetch playlists (supports both API key and OAuth)
app.get("/playlists", async (req, res) => {
  const channelId = process.env.YT_CHANNEL_ID;

  try {
    let youtube;
    let channelIdToUse;

    if (useApiKey) {
      // API Key approach - fetch public playlists from specified channel
      if (!API_KEY) {
        return res
          .status(500)
          .send("API key not configured. Set YT_API_KEY environment variable.");
      }

      if (!channelId) {
        return res
          .status(400)
          .send(
            "Channel ID required when using API key. Use: /playlists?channelId=UCxxxxxxxxxxxxxxxxxxxxxx"
          );
      }

      youtube = google.youtube({ version: "v3", auth: API_KEY });
      channelIdToUse = channelId as string;
    } else {
      // OAuth approach - fetch all playlists from authenticated user's channel
      const stored = loadTokens();
      if (!stored || !stored.tokens) {
        return res.status(403).send("Server not authorized. Run /auth first.");
      }

      oauth2Client.setCredentials(stored.tokens);
      youtube = google.youtube({ version: "v3", auth: oauth2Client });

      // Get channel info to get the channel ID
      const channelResponse = await youtube.channels.list({
        part: ["contentDetails"],
        mine: true,
      });

      if (
        !channelResponse.data.items ||
        channelResponse.data.items.length === 0
      ) {
        return res.status(404).send("No channel found for this account.");
      }

      channelIdToUse = channelResponse.data.items[0].id;
    }

    // Fetch playlists
    const playlistsResponse = await youtube.playlists.list({
      part: ["snippet", "contentDetails"],
      channelId: channelIdToUse,
      maxResults: 50,
    });

    const playlists = playlistsResponse.data.items || [];

    if (playlists.length === 0) {
      return res.json({
        success: true,
        message: useApiKey
          ? "No public playlists found for this channel."
          : "No playlists found for this account.",
        playlists: [],
        channelId: channelIdToUse,
        authMethod: useApiKey ? "API Key" : "OAuth",
      });
    }

    const formattedPlaylists = playlists.map((playlist) => ({
      id: playlist.id,
      title: playlist.snippet?.title || "Untitled Playlist",
      description: playlist.snippet?.description || "No description",
      videoCount: playlist.contentDetails?.itemCount || 0,
      privacy: playlist.snippet?.privacyStatus || "Unknown",
      createdAt: playlist.snippet?.publishedAt || null,
      thumbnail: playlist.snippet?.thumbnails?.default?.url || null,
    }));

    res.json({
      success: true,
      message: `Found ${playlists.length} ${
        useApiKey ? "public " : ""
      }playlist(s)`,
      playlists: formattedPlaylists,
      channelId: channelIdToUse,
      authMethod: useApiKey ? "API Key" : "OAuth",
    });
  } catch (error) {
    console.error("Error fetching playlists:", error);
    res.status(500).send("Failed to fetch playlists");
  }
});

// 3) Example endpoint to upload a video and thumbnail using stored tokens (no browser)
app.post(
  "/upload",
  upload.fields([
    { name: "video", maxCount: 1 },
    { name: "thumbnail", maxCount: 1 },
  ]),
  async (req, res) => {
    console.log("Upload request received");
    console.log("Request body:", req.body);
    console.log("Request files:", req.files);

    // Check if video file was uploaded
    const files = req.files as { [fieldname: string]: Express.Multer.File[] };
    if (!files.video || files.video.length === 0) {
      return res
        .status(400)
        .send(
          "No video file uploaded. Please include a 'video' field in your form data."
        );
    }

    const videoFile = files.video[0];
    const thumbnailFile =
      files.thumbnail && files.thumbnail.length > 0 ? files.thumbnail[0] : null;

    // Ensure token exists
    const stored = loadTokens();
    if (!stored || !stored.tokens)
      return res.status(403).send("Server not authorized. Run /auth first.");

    // Attach tokens to client; google library will refresh access tokens automatically using refresh_token
    oauth2Client.setCredentials(stored.tokens);

    const youtube = google.youtube({ version: "v3", auth: oauth2Client });

    // metadata: accept via body
    const {
      title = "No title",
      description = "",
      tags = [],
      privacyStatus = "unlisted",
      playlistId,
    } = req.body;

    // Validate privacy status
    const validPrivacyStatuses = ["public", "unlisted", "private"];
    if (!validPrivacyStatuses.includes(privacyStatus)) {
      return res
        .status(400)
        .send(
          `Invalid privacy status. Must be one of: ${validPrivacyStatuses.join(
            ", "
          )}`
        );
    }
    try {
      const videoPath = videoFile.path;
      console.log("Video file path:", videoPath);
      console.log("Thumbnail file path:", thumbnailFile?.path);

      const insertRes = await youtube.videos.insert({
        part: ["snippet", "status"],
        requestBody: {
          snippet: { title, description, tags, categoryId: "22" },
          status: { privacyStatus },
        },
        media: { body: fs.createReadStream(videoPath) },
      });

      const videoId = insertRes.data.id;

      let thumbnailUploaded = false;
      let addedToPlaylist = false;
      // Upload thumbnail if provided
      if (thumbnailFile && videoId) {
        try {
          await youtube.thumbnails.set({
            videoId: videoId,
            media: { body: fs.createReadStream(thumbnailFile.path) },
          });
          console.log("Thumbnail uploaded successfully");
          thumbnailUploaded = true;
        } catch (thumbnailErr) {
          console.error("Thumbnail upload error:", thumbnailErr);
          // Don't fail the entire request if thumbnail upload fails
        }
      }

      // Add video to playlist if playlistId is provided
      if (playlistId && videoId) {
        try {
          await youtube.playlistItems.insert({
            part: ["snippet"],
            requestBody: {
              snippet: {
                playlistId: playlistId,
                resourceId: {
                  kind: "youtube#video",
                  videoId: videoId,
                },
              },
            },
          });
          console.log("Video added to playlist successfully");
          addedToPlaylist = true;
        } catch (playlistErr) {
          console.error("Playlist addition error:", playlistErr);
          // Don't fail the entire request if playlist addition fails
        }
      }

      // cleanup uploaded files
      fs.unlinkSync(videoPath);
      if (thumbnailFile) {
        fs.unlinkSync(thumbnailFile.path);
      }

      res.json({
        success: true,
        videoId,
        url: `https://youtu.be/${videoId}`,
        thumbnailUploaded,
        addedToPlaylist,
        playlistId: playlistId || null,
      });
    } catch (err) {
      console.error("Upload error:", err);
      // cleanup uploaded files on error
      try {
        if (videoFile && videoFile.path) {
          fs.unlinkSync(videoFile.path);
        }
        if (thumbnailFile && thumbnailFile.path) {
          fs.unlinkSync(thumbnailFile.path);
        }
      } catch (cleanupErr) {
        console.error("Error cleaning up files:", cleanupErr);
      }
      res.status(500).send("Upload failed");
    }
  }
);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on ${PORT}`));
