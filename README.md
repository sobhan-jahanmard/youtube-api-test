Limitatios:

- We will need to use Oauth2 auth system which will require us to open up auth every once in a while and ask the user to authenticate with the with the email that is linked to the youtube channel ( the authentication will be saved on the server so all users will use the same tokens, not sure if it expires, we will see in the long run but I think it's ok )
- the thumbnail requires youtube configuration, it is implemented in the code but for my account I am getting 403 because of my youtube account
- We will need to implement a task driver architecture for the youtube uploads, will need to bring back bullmq or other queuing systems to the CMS
- For fetching the playlist, we can use the api keys but that only gives us back the public playlists
