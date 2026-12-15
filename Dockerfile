FROM mcr.microsoft.com/dotnet/sdk:10.0 AS data-store-build
WORKDIR /src
COPY database/DataStore.csproj ./
RUN dotnet restore DataStore.csproj
COPY database/Program.cs ./
RUN dotnet publish DataStore.csproj --configuration Release --no-restore --runtime linux-x64 --self-contained true --output /out

FROM mcr.microsoft.com/powershell:7.5-ubuntu-24.04
WORKDIR /app
COPY --from=data-store-build /out/dukacare-data-store /usr/local/bin/dukacare-data-store
RUN chmod 755 /usr/local/bin/dukacare-data-store
COPY index.html app.js styles.css server.ps1 ./
ENV DUKACARE_DATABASE_MODE=postgres
ENV DUKACARE_DATA_STORE=/usr/local/bin/dukacare-data-store
ENV DUKACARE_SECURE_COOKIES=1
EXPOSE 8080
CMD ["pwsh", "-NoLogo", "-NoProfile", "-File", "/app/server.ps1", "-Port", "8080", "-BindAddress", "+"]
