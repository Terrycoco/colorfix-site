<?php
declare(strict_types=1);
namespace App\SOC\Endpoints;
use App\SOC\Services\SOCNotebookService;
use App\SOC\Repos\PdoSOCTopicRepository;
use App\SOC\Repos\PdoSOCContentRepository;
use App\SYSTEM\Http\AdminHttp;
use PDO;
use InvalidArgumentException;
use DomainException;
use Throwable;
final class NotebookEndpoint {
    public static function handle(PDO $pdo, string $resource): never {
        try {
            $service=new SOCNotebookService(new PdoSOCTopicRepository($pdo),new PdoSOCContentRepository($pdo));
            $method=$_SERVER['REQUEST_METHOD']??'GET';
            if ($method==='GET') AdminHttp::respond(['ok'=>true,'items'=>$resource==='topics'?$service->topics():$service->writings($_GET['topic_id']??null)]);
            if ($method!=='POST') { header('Allow: GET, POST'); AdminHttp::respond(['ok'=>false,'error'=>'GET or POST required.'],405); }
            AdminHttp::requireSameOrigin();
            $input=AdminHttp::input();
            $item=$resource==='topics'?$service->changeTopic($input):$service->changeContent($input);
            AdminHttp::respond(['ok'=>true,'item'=>$item]);
        } catch (InvalidArgumentException $e) { AdminHttp::respond(['ok'=>false,'error'=>$e->getMessage()],400); }
        catch (DomainException $e) { AdminHttp::respond(['ok'=>false,'error'=>$e->getMessage()],409); }
        catch (Throwable $e) { error_log('SOC notebook: '.get_class($e)); AdminHttp::respond(['ok'=>false,'error'=>'Unable to complete the notebook request.'],500); }
    }
}
