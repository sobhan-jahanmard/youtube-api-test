import FormData from "form-data";
import fs from "fs";
import fetch from "node-fetch";

async function testUpload() {
  try {
    const form = new FormData();

    // Add the video file
    form.append("video", fs.createReadStream("./video.mp4"));
    form.append("thumbnail", fs.createReadStream("./thumbnail.jpeg"));

    // Add metadata
    form.append("title", "Test Video Upload");
    form.append("description", "This is a test video upload");
    form.append("tags", "test,video,upload");
    form.append("privacyStatus", "unlisted");

    console.log("Sending upload request...");

    const response = await fetch("http://localhost:3000/upload", {
      method: "POST",
      body: form,
    });

    const result = await response.text();
    console.log("Response status:", response.status);
    console.log("Response body:", result);
  } catch (error) {
    console.error("Error:", error.message);
  }
}

testUpload();
