# Bingo API (Called It! purchase checks): multi-stage build. Built on GitHub by lechdigital-infra's deploy-app workflow
# and streamed to the server. The build context is server/. global.json is not copied: the image brings its own SDK.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /repo
COPY NuGet.config Directory.Build.props Directory.Packages.props .editorconfig ./
COPY src/Bingo.Api/ src/Bingo.Api/
RUN dotnet restore src/Bingo.Api/Bingo.Api.csproj
# The commit goes into the version ("0.1.0+<commit>"), which /health reports and the deploy checks.
ARG GIT_SHA=unknown
RUN dotnet publish src/Bingo.Api/Bingo.Api.csproj -c Release -o /app --no-restore -p:SourceRevisionId=$GIT_SHA

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Bingo.Api.dll"]
